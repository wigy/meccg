#!/usr/bin/env python3
"""Apprentice trainer for expert iteration (item C1 of
specs/2026-12-01-ai-player-improvement-plan.md).

Consumes the JSONL written by `npm run export-exit -w @meccg/sim` and fits an
action-in Q network (DouZero style): the state is encoded once, each legal
candidate is encoded on its own, and a shared head scores every
(state, candidate) pair. The branching factor is a runtime set size, never
an architecture constant.

- **Card vectors come from printed content**, not ids: the export header
  carries the card-content table (one row per vocabulary index), and a
  linear layer maps a row to the card vector. A card never seen in training
  is described by what is printed on it.
- **Targets are the search's root Q-values**: each searched candidate's mean
  playout value, weighted by its playout count. The move the search chose
  is not in the data and is never a target.
- **Auxiliary heads** predict the game's outcome, each seat's final
  marshalling points by category, and the game length (KataGo found
  auxiliary targets speed learning up).
- **Heuristics 1's prior is an input** when the export carries one
  (`priorWidth` in the header): its weight share, tie flag and rank for each
  candidate join the candidate's features. The targets are still playout
  values, so the net learns where the heuristic is wrong rather than
  copying it.
- **Value-only samples** (no candidates, `q: []`) from cheap outcome games
  train the value and auxiliary heads only; the Q loss averages over the
  rows that have targets.
- **Generations aggregate**: `--data` takes several files, and `--init`
  warm-starts from earlier weights instead of training from scratch.

The loss on Q has two parts: the plain error, and the error after removing
each decision's mean. The second is what ranks candidates. Most samples of a
short-horizon search have every candidate at the same value, so without it
the net can fit the level of a position and learn nothing about its moves.

Weights are exported as JSON (shapes + flat row-major data) for the pure
TypeScript forward pass in `src/agents/apprentice-agent.ts`, with a self-test
block (real inputs and this trainer's outputs) that the TS side replays.

Usage:
  python3 train_exit.py --data exit.jsonl [--data older.jsonl ...] --out apprentice.json
    [--init previous.json] [--epochs 8] [--batch 64] [--lr 1e-3] [--holdout 0.2]
    [--seed 0] [--dims full|mini|large] [--value-weight 0.5] [--aux-weight 0.1]
    [--rank-weight 1.0] [--weight-decay 0]
"""

import argparse
import json
import math
import random

import torch
import torch.nn as nn
import torch.nn.functional as F

# Column layout of feature spec v1 (see packages/sim/src/features/).
ENTITY_WIDTH = 13
ENTITY_ZONE_COL = 0
ENTITY_CARD_COL = 2
ENTITY_BEARER_COL = 5
ENTITY_NUMERIC_COLS = [1, 3, 4, 6, 7, 8, 9, 10, 11, 12]
CAND_WIDTH = 9
CAND_TYPE_COL = 0
CAND_REF_COLS = [3, 4, 5, 6]
CAND_NUMERIC_COLS = [1, 2, 7, 8]
MAX_ZONE_ROWS = 16

# Q targets are mean playout TSD; a decided game scores ±WIN_TSD (30), so
# dividing by it maps every target into [-1, 1] (src/search/rollout.ts).
Q_SCALE = 30.0
# Auxiliary targets: 6 MP categories per seat (self first) and the game length.
AUX_WIDTH = 13
MP_SCALE = 10.0
TURN_SCALE = 50.0

DIM_PRESETS = {
    # d_card, d_type, d_zone, d_entity, d_global, d_state, d_cand, d_score
    "large": (24, 24, 12, 64, 64, 128, 64, 128),
    "full": (16, 16, 8, 32, 32, 64, 32, 64),
    "mini": (4, 4, 2, 8, 8, 16, 8, 16),
}


class ExitNet(nn.Module):
    """Action-in Q network with value and auxiliary heads."""

    def __init__(self, content, action_types, global_width, dims, prior_width=0, card_encoding="content"):
        super().__init__()
        self.prior_width = prior_width
        self.card_encoding = card_encoding
        d_card, d_type, d_zone, d_ent, d_glob, d_state, d_cand, d_score = dims
        # The content table is data, not a parameter: the TS side rebuilds it
        # from the card pool, and the self-test proves the two agree.
        self.register_buffer("content", content)
        # Card vectors: a linear map of the printed-content row, a learned
        # vector per card id, or their sum ("both").
        if card_encoding != "id":
            self.card_lin = nn.Linear(content.shape[1], d_card)
        if card_encoding != "content":
            self.card_id = nn.Embedding(content.shape[0], d_card)
            nn.init.normal_(self.card_id.weight, std=0.1)
        self.emb_type = nn.Embedding(action_types + 1, d_type)
        self.emb_zone = nn.Embedding(MAX_ZONE_ROWS, d_zone)
        self.ent_lin = nn.Linear(d_zone + 2 * d_card + len(ENTITY_NUMERIC_COLS), d_ent)
        self.glob_lin = nn.Linear(global_width, d_glob)
        self.torso = nn.Linear(d_ent + d_glob, d_state)
        self.cand_lin = nn.Linear(d_type + d_card + len(CAND_NUMERIC_COLS) + prior_width, d_cand)
        self.q1 = nn.Linear(d_state + d_cand, d_score)
        self.q2 = nn.Linear(d_score, 1)
        self.value1 = nn.Linear(d_state + global_width, d_score // 2)
        self.value2 = nn.Linear(d_score // 2, 1)
        self.aux = nn.Linear(d_state + global_width, AUX_WIDTH)

    def cards(self, index):
        """Vocabulary indices [...] -> card vectors [..., d_card]."""
        index = index.long()
        if self.card_encoding == "id":
            return F.relu(self.card_id(index))
        vector = self.card_lin(self.content[index])
        if self.card_encoding == "both":
            vector = vector + self.card_id(index)
        return F.relu(vector)

    def encode_state(self, glob, entities, entity_mask):
        zone = self.emb_zone(entities[:, :, ENTITY_ZONE_COL].long())
        card = self.cards(entities[:, :, ENTITY_CARD_COL])
        bearer = self.cards(entities[:, :, ENTITY_BEARER_COL])
        nums = entities[:, :, ENTITY_NUMERIC_COLS]
        rows = F.relu(self.ent_lin(torch.cat([zone, card, bearer, nums], dim=2)))
        rows = rows * entity_mask.unsqueeze(2)
        pooled = rows.sum(dim=1) / entity_mask.sum(dim=1, keepdim=True).clamp(min=1.0)
        g = F.relu(self.glob_lin(glob))
        return F.relu(self.torso(torch.cat([g, pooled], dim=1)))

    def forward(self, glob, entities, entity_mask, candidates, prior):
        """-> q [B,C] in [-1,1], value [B] in [-1,1], aux [B,AUX_WIDTH].
        `prior` [B,C,prior_width] is Heuristics 1's opinion of each candidate
        (an input, never a target); width 0 when the net does not read it."""
        state = self.encode_state(glob, entities, entity_mask)
        act = self.emb_type(candidates[:, :, CAND_TYPE_COL].long())
        refs = self.cards(candidates[:, :, CAND_REF_COLS]).mean(dim=2)
        nums = candidates[:, :, CAND_NUMERIC_COLS]
        cand = F.relu(self.cand_lin(torch.cat([act, refs, nums, prior], dim=2)))
        expanded = state.unsqueeze(1).expand(-1, cand.shape[1], -1)
        q = torch.tanh(self.q2(F.relu(self.q1(torch.cat([expanded, cand], dim=2))))).squeeze(2)
        head_in = torch.cat([state, glob], dim=1)
        value = torch.tanh(self.value2(F.relu(self.value1(head_in)))).squeeze(1)
        return q, value, self.aux(head_in)


def load_dataset(paths):
    """Parses export files -> (header, examples). Each example is
    (decision, z, aux), from the acting seat's side; games that did not
    complete are dropped. All headers must share the feature spec, the card
    vocabulary and the content layout."""
    header = None
    examples = []
    for file_index, path in enumerate(paths):
        file_header = None
        decisions = []
        results = {}
        with open(path, "rb") as handle:
            for raw in handle:
                record = json.loads(raw)
                kind = record.get("k")
                if kind == "d":
                    decisions.append(record)
                elif kind == "r":
                    results[record["game"]] = record
                elif kind == "h":
                    file_header = record
        if file_header is None or file_header.get("kind") != "meccg-exit-data":
            raise SystemExit(f"{path}: not an export-exit file")
        if header is None:
            header = file_header
        else:
            for key in ("featureSpecVersion", "vocabHash", "cardContentVersion", "priorWidth", "priorVersion"):
                if file_header.get(key) != header.get(key):
                    raise SystemExit(f"{path}: {key} differs from {paths[0]}")
        for d in decisions:
            result = results.get(d["game"])
            if result is None or result.get("outcome") != "completed":
                continue
            seat = d["seat"]
            winner = result.get("winnerIndex")
            z = 0.0 if winner is None else (1.0 if winner == seat else -1.0)
            mp = result["mp"]
            aux = [v / MP_SCALE for v in mp[seat]] + [v / MP_SCALE for v in mp[1 - seat]]
            aux.append(result["turns"] / TURN_SCALE)
            d["game"] = file_index * 1_000_000 + d["game"]
            examples.append((d, z, aux))
    return header, examples


def collate(batch, global_width, prior_width):
    size = len(batch)
    max_e = max(1, max(len(d["entities"]) for d, _, _ in batch))
    # Value-only samples carry no candidates; keep one padded column.
    max_c = max(1, max(len(d.get("candidates", [])) for d, _, _ in batch))
    glob = torch.zeros(size, global_width)
    entities = torch.zeros(size, max_e, ENTITY_WIDTH)
    entity_mask = torch.zeros(size, max_e)
    candidates = torch.zeros(size, max_c, CAND_WIDTH)
    prior = torch.zeros(size, max_c, prior_width)
    target = torch.zeros(size, max_c)
    weight = torch.zeros(size, max_c)
    value = torch.zeros(size)
    aux = torch.zeros(size, AUX_WIDTH)
    for i, (d, z, a) in enumerate(batch):
        glob[i] = torch.tensor(d["global"])
        if d["entities"]:
            ents = torch.tensor(d["entities"])
            entities[i, : ents.shape[0]] = ents
            entity_mask[i, : ents.shape[0]] = 1.0
        if d.get("candidates"):
            cands = torch.tensor(d["candidates"])
            candidates[i, : cands.shape[0]] = cands
        if prior_width and d.get("prior"):
            p = torch.tensor(d["prior"])
            prior[i, : p.shape[0]] = p
        total = sum(count for _, _, count in d["q"]) or 1
        for index, mean, count in d["q"]:
            target[i, index] = max(-1.0, min(1.0, mean / Q_SCALE))
            weight[i, index] = count / total
        value[i] = z
        aux[i] = torch.tensor(a)
    return glob, entities, entity_mask, candidates, prior, target, weight, value, aux


def q_losses(q, target, weight):
    """(plain, centred) count-weighted squared errors, mean over the
    decisions that have Q targets (value-only samples have none)."""
    has_q = weight.sum(dim=1) > 0
    if not bool(has_q.any()):
        zero = q.sum() * 0.0
        return zero, zero
    plain = (weight * (q - target) ** 2).sum(dim=1)
    q_mean = (weight * q).sum(dim=1, keepdim=True)
    t_mean = (weight * target).sum(dim=1, keepdim=True)
    centred = (weight * ((q - q_mean) - (target - t_mean)) ** 2).sum(dim=1)
    return plain[has_q].mean(), centred[has_q].mean()


def evaluate(net, examples, global_width, prior_width, batch_size):
    """Holdout diagnostics. Q error in TSD; on decisions whose searched
    candidates differ in value, how often the net orders a pair the way the
    search did and picks the search's best. With a prior, `h1_top1_best` is
    the same hit rate for Heuristics 1's own pick: the bar a reranker has to
    clear. These describe the fit only —
    whether the apprentice plays better is a gate's question."""
    net.eval()
    sq_err = weight_sum = 0.0
    pairs = agree = top_n = top_hit = h1_hit = 0
    value_hit = value_n = 0
    value_sq = 0.0
    value_rows = 0
    searched_hit = searched_n = 0
    with torch.no_grad():
        for start in range(0, len(examples), batch_size):
            batch = examples[start : start + batch_size]
            glob, ents, emask, cands, prior, target, weight, value, _ = collate(batch, global_width, prior_width)
            q, v, _ = net(glob, ents, emask, cands, prior)
            sq_err += float((weight * (q - target) ** 2).sum()) * Q_SCALE ** 2
            weight_sum += float(weight.sum())
            value_sq += float(((v - value) ** 2).sum())
            value_rows += len(batch)
            for i, (d, z, _) in enumerate(batch):
                searched = [(index, mean) for index, mean, _ in d["q"]]
                if len({mean for _, mean in searched}) > 1:
                    for a in range(len(searched)):
                        for b in range(a + 1, len(searched)):
                            (ia, ma), (ib, mb) = searched[a], searched[b]
                            if ma == mb:
                                continue
                            pairs += 1
                            agree += int((float(q[i, ia]) > float(q[i, ib])) == (ma > mb))
                    best = max(mean for _, mean in searched)
                    pick = max(searched, key=lambda s: float(q[i, s[0]]))[0]
                    top_n += 1
                    top_hit += int(dict(searched)[pick] == best)
                    if prior_width:
                        h1_pick = max(searched, key=lambda s: d["prior"][s[0]][0])[0]
                        h1_hit += int(dict(searched)[h1_pick] == best)
                if z != 0:
                    value_n += 1
                    value_hit += int((float(v[i]) > 0) == (z > 0))
                    if d["q"]:
                        searched_n += 1
                        searched_hit += int((float(v[i]) > 0) == (z > 0))
    net.train()
    return {
        "q_rmse_tsd": math.sqrt(sq_err / max(weight_sum, 1e-9)),
        "pair_order": agree / pairs if pairs else float("nan"),
        "pairs": pairs,
        "top1_best": top_hit / top_n if top_n else float("nan"),
        "informative": top_n,
        "h1_top1_best": h1_hit / top_n if top_n and prior_width else float("nan"),
        "value_sign": value_hit / value_n if value_n else float("nan"),
        "value_mse": value_sq / value_rows if value_rows else float("nan"),
        "value_sign_searched": searched_hit / searched_n if searched_n else float("nan"),
    }


def tensor_json(tensor):
    return {"shape": list(tensor.shape), "data": [round(float(x), 7) for x in tensor.flatten()]}


def load_init(net, path):
    with open(path) as handle:
        payload = json.load(handle)
    if payload.get("kind") != "meccg-exit-weights":
        raise SystemExit(f"--init {path}: not apprentice weights")
    state = net.state_dict()
    for name, t in payload["weights"].items():
        if name not in state or list(state[name].shape) != t["shape"]:
            raise SystemExit(f"--init {path}: tensor {name} does not fit this network")
        state[name] = torch.tensor(t["data"]).reshape(t["shape"])
    net.load_state_dict(state)


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--data", action="append", required=True)
    parser.add_argument("--out", required=True)
    parser.add_argument("--init")
    parser.add_argument("--epochs", type=int, default=8)
    parser.add_argument("--batch", type=int, default=64)
    parser.add_argument("--lr", type=float, default=1e-3)
    parser.add_argument("--holdout", type=float, default=0.2)
    parser.add_argument("--seed", type=int, default=0)
    parser.add_argument("--dims", choices=sorted(DIM_PRESETS), default="full")
    parser.add_argument("--value-weight", type=float, default=0.5)
    parser.add_argument("--aux-weight", type=float, default=0.1)
    parser.add_argument("--rank-weight", type=float, default=1.0)
    parser.add_argument("--weight-decay", type=float, default=0.0)
    parser.add_argument("--card-encoding", choices=("content", "id", "both"), default="content",
                        help="card vectors from printed content, a learned vector per card id, or both summed")
    args = parser.parse_args()

    random.seed(args.seed)
    torch.manual_seed(args.seed)
    header, examples = load_dataset(args.data)
    if not examples:
        raise SystemExit("no usable decisions (no completed games?)")
    games = sorted({d["game"] for d, _, _ in examples})
    # Hold out the same games of each file whatever else is loaded, so adding
    # a file (say, value-only outcome games) leaves the other files' holdout
    # unchanged and runs stay comparable.
    held = set()
    for file_index in sorted({g // 1_000_000 for g in games}):
        in_file = [g for g in games if g // 1_000_000 == file_index]
        random.Random(args.seed * 1009 + file_index).shuffle(in_file)
        if len(in_file) > 1:
            held.update(in_file[: max(1, int(len(in_file) * args.holdout))])
    train = [e for e in examples if e[0]["game"] not in held]
    test = [e for e in examples if e[0]["game"] in held]
    global_width = header["globalWidth"]
    prior_width = header.get("priorWidth", 0)
    content = torch.tensor(header["cardContent"], dtype=torch.float32)
    dims = DIM_PRESETS[args.dims]
    net = ExitNet(content, header["actionTypeCount"], global_width, dims, prior_width, args.card_encoding)
    if args.init:
        load_init(net, args.init)
    params = sum(p.numel() for p in net.parameters())
    value_only = sum(1 for d, _, _ in examples if not d["q"])
    print(f"data: {len(examples)} decisions ({value_only} value-only) from {len(games)} games "
          f"({len(train)} train / {len(test)} holdout); net '{args.dims}', {params} parameters, "
          f"prior width {prior_width}, cards by {args.card_encoding}")

    optimizer = torch.optim.Adam(net.parameters(), lr=args.lr, weight_decay=args.weight_decay)
    for epoch in range(args.epochs):
        random.shuffle(train)
        totals = [0.0, 0.0, 0.0, 0.0]
        batches = 0
        for start in range(0, len(train), args.batch):
            glob, ents, emask, cands, prior, target, weight, value, aux = collate(
                train[start : start + args.batch], global_width, prior_width)
            q, v, a = net(glob, ents, emask, cands, prior)
            plain, centred = q_losses(q, target, weight)
            value_loss = F.mse_loss(v, value)
            aux_loss = F.mse_loss(a, aux)
            loss = plain + args.rank_weight * centred + args.value_weight * value_loss + args.aux_weight * aux_loss
            optimizer.zero_grad()
            loss.backward()
            optimizer.step()
            for k, x in enumerate((plain, centred, value_loss, aux_loss)):
                totals[k] += float(x)
            batches += 1
        line = " ".join(f"{name} {total / max(batches, 1):.4f}"
                        for name, total in zip(("q", "rank", "value", "aux"), totals))
        if test:
            m = evaluate(net, test, global_width, prior_width, args.batch)
            line += (f" | holdout q-rmse {m['q_rmse_tsd']:.2f} TSD, pair order {m['pair_order']:.3f} "
                     f"({m['pairs']}), top-1 best {m['top1_best']:.3f} ({m['informative']}), "
                     f"value sign {m['value_sign']:.3f} (searched {m['value_sign_searched']:.3f}), value mse {m['value_mse']:.3f}")
            if prior_width:
                line += f", H1 pick top-1 {m['h1_top1_best']:.3f}"
        print(f"epoch {epoch + 1}/{args.epochs}: {line}")

    # Self-test: a few real examples and this network's outputs on them.
    net.eval()
    picks = [e for e in (test or train) if e[0]["q"]][:3]
    self_test = []
    with torch.no_grad():
        for d, _, _ in picks:
            glob, ents, emask, cands, prior, *_ = collate([(d, 0.0, [0.0] * AUX_WIDTH)], global_width, prior_width)
            q, v, a = net(glob, ents, emask, cands, prior)
            self_test.append({
                "global": d["global"], "entities": d["entities"], "candidates": d["candidates"],
                **({"prior": d["prior"]} if prior_width else {}),
                "q": [round(float(x), 6) for x in q[0]], "value": round(float(v[0]), 6),
                "aux": [round(float(x), 6) for x in a[0]],
            })
    # The content rows those samples read, so the TS side replays the
    # self-test on the trainer's own inputs. Card data keeps changing; a row
    # rewritten by an ordinary card edit would otherwise read as forward-pass
    # drift. An id-encoded net never touches a content row.
    self_test_content = {}
    if args.card_encoding != "id":
        referenced = set()
        for case in self_test:
            for row in case["entities"]:
                referenced.update((int(row[ENTITY_CARD_COL]), int(row[ENTITY_BEARER_COL])))
            for row in case["candidates"]:
                referenced.update(int(row[col]) for col in CAND_REF_COLS)
        self_test_content = {
            str(index): [float(x) for x in header["cardContent"][index]]
            for index in sorted(referenced)
            if 0 <= index < len(header["cardContent"])
        }
    weights = {name: tensor_json(t) for name, t in net.state_dict().items() if name != "content"}
    payload = {
        "kind": "meccg-exit-weights",
        "formatVersion": 1,
        "featureSpecVersion": header["featureSpecVersion"],
        "cardContentVersion": header["cardContentVersion"],
        "vocabSize": header["vocabSize"],
        "vocabHash": header["vocabHash"],
        "actionTypeCount": header["actionTypeCount"],
        "globalWidth": global_width,
        "contentWidth": int(content.shape[1]),
        "cardEncoding": args.card_encoding,
        "priorWidth": prior_width,
        "priorVersion": header.get("priorVersion"),
        "qScale": Q_SCALE,
        "dims": {"preset": args.dims, "values": list(dims)},
        "trainedOn": {"files": args.data, "decisions": len(examples), "games": len(games),
                      "generations": sorted({h for h in [header.get("generation")]}),
                      "init": args.init},
        "weights": weights,
        "selfTest": self_test,
        **({"selfTestContent": self_test_content} if self_test_content else {}),
    }
    with open(args.out, "w") as handle:
        json.dump(payload, handle)
    print(f"wrote {args.out}")


if __name__ == "__main__":
    main()
