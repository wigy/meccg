export * from './types/index.js';
export * from './constants.js';
export { loadCardPool, isSynthesizedActsAsSiteId } from './data/index.js';
export { extractRuleRefs } from './rule-refs.js';
export { formatGameState, formatPlayerView, formatCardName, formatDefName, formatCardList, describeAction, extractActionCardDefs, redactActionForAudience, buildCompanyNames, buildAgentNames, getTitleCharacter, stripCardMarkers, formatSignedNumber, buildInstanceLookup, CARD_TYPE_CSS, getCardCss, describeAttackLogEntry, describeAttackTotals, describeRollBreakdown, formatRollTerms } from './format.js';
export { createRng, nextRng, nextInt, shuffle } from './rng.js';
export * from './card-ids.js';
export { cardImageProxyPath, cardImageRawUrl } from './card-images.js';
export { matchesCondition, matchesContext, hasPlayFlag, hasNoDirectInfluenceRestriction } from './effects/index.js';
export { evaluateRules, evaluateAction, viableActions, renderTemplate } from './rules/index.js';
export type { Rule, RuleSet, EvaluatedAction } from './rules/index.js';
export { CHARACTER_DRAFT_RULES, STAGE_RESOURCE_DRAFT_RULES, CHARACTER_DECK_DRAFT_RULES, SITE_SELECTION_RULES, ITEM_DRAFT_RULES, MAX_STARTING_ITEMS, createMovementRules, BASE_MAX_REGION_DISTANCE, AGENT_MAX_REGION_DISTANCE } from './rules/index.js';
export { getAlignmentRules, crossAlignmentInfluencePenalty, extraGeneralInfluence } from './alignment-rules.js';
export type { AlignmentRules } from './alignment-rules.js';
export { getPlayerIndex, setupStepContext, computeTournamentScore, computeTournamentBreakdown, stayUntappedPenalty, sumMarshallingPoints, MP_SOURCES, canNegotiateEarlyCouncil } from './state-utils.js';
export { cardsAttachedToSite, isAttachedToPresentSite } from './site-attachments.js';
export { cardsAttachedToCompany, isAttachedToPresentCompany } from './company-attachments.js';
export { cardsAttachedToCharacter, isAttachedToPresentCharacter, cardsHeldByCharacter, isHeldByPresentCharacter } from './character-attachments.js';
export { effectiveItemCorruptionPoints, collectItemModifiersFromDefs, itemModifierDeltas, attachedItemCorruptionDelta } from './item-corruption.js';
export type { InPlayItemModifier } from './item-corruption.js';
export { resolveThrallCharacterPairings, hasCharacterPlayTargetEffect, matchesCharacterPlayTarget } from './stage-resource-characters.js';
export type { StageResourceCharacterRef, ThrallCharacterPairing } from './stage-resource-characters.js';
export { buildMovementMap, getReachableSites, findRegionPaths, regionDistanceInclusive } from './movement-map.js';
export type { MovementMap, MovementType, ReachableSite } from './movement-map.js';
export { effectiveGeneralInfluence, generalInfluenceControlLimit, regionTypeCounts, stagePointsOfCard, siteMatchesEntry, hasCardEffect } from './engine/reducer-utils.js';
export type { RegionTypeCounts } from './engine/reducer-utils.js';
// The draw-modifier arithmetic, for consumers that must predict a draw count
// without a `GameState` to collect effects from — the AI reads a `PlayerView`
// and needs the engine's own summation rather than a second copy of it.
export { resolveDrawModifier } from './engine/effects/index.js';
export type { CollectedEffect } from './engine/effects/index.js';
export { reduce } from './engine/reducer.js';
export type { ReducerResult } from './engine/reducer.js';
export { computeLegalActions, computePlayerFacingActions, withConcedeAction, withMetaActions, isMetaAction, META_ACTION_TYPES } from './engine/legal-actions/index.js';
export type { MetaActionOptions } from './engine/legal-actions/index.js';
export { currentHazardLimit, effectiveHazardLimit, facingAttackHazardLimitBonus, extraDrawHazardLimitBonus } from './engine/hazard-limit.js';
export { describeArrivalMode } from './engine/arrival-modes.js';
// The browser shows site paths with active region-type remaps (Fog, Fell Winter) applied.
export { applyRegionTypeRemaps, regionTypeRemapsFromCardsInPlay } from './engine/region-keying.js';
export { isDetainmentAttack } from './engine/detainment.js';
export { defenderCombatProwess } from './engine/strike-prowess.js';
// The AI's playability mirror needs the engine's own reading of which sites
// count as Under-deeps and of an automatic-attack's race.
export { isDeepMinesSite, computeMovementPreview, computeCompanyMovementPreview } from './engine/legal-actions/organization-companies.js';
export { normalizeCreatureRace } from './engine/effects/resolver.js';
export type { DetainmentContext } from './engine/detainment.js';
export { canonicalActionKey, stampActionIds } from './engine/action-id.js';
export { startCapture, flushCapture, setEngineConsoleLog } from './engine/legal-actions/log.js';
export { createGame, createGameQuickStart, applyDraftResults } from './engine/init.js';
export type { GameConfig, PlayerConfig, QuickStartGameConfig, QuickStartPlayerConfig } from './engine/init.js';
export { isUsableInSection, sameDeckContents, validateDeck } from './deck-validation.js';
export type { DeckValidationError, DeckValidationOptions, DeckSection } from './deck-validation.js';
export * from './tutorial/index.js';
export * from './sealed/index.js';
export * from './scenarios/index.js';
