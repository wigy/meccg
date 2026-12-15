/**
 * @module sealed/fixed-packs
 *
 * The fixed part of the starter decks. Every The Wizards and The Lidless Eye
 * starter held one of five known 24-card packs, which is what guarantees that a
 * sealed pool has avatars, a starting company, and factions with their sites.
 *
 * Transcribed from the "Fixed pack specs" of the Council of the Isles of the
 * Dead that Live (https://meccg.es/meta/cards/list/Fixed%20Sets.pdf). The `F#`
 * rarity codes record in how many of the five packs a card appears, which the
 * tests use to verify the transcription.
 */

import type { CardDefinitionId } from '../types/common.js';

/** The five fixed packs of each starter deck. */
export type FixedPackId =
  | 'tw-fixed-1' | 'tw-fixed-2' | 'tw-fixed-3' | 'tw-fixed-4' | 'tw-fixed-5'
  | 'le-fixed-1' | 'le-fixed-2' | 'le-fixed-3' | 'le-fixed-4' | 'le-fixed-5';

/** Card ids of every fixed pack; a card listed twice is in the pack twice. */
export const FIXED_PACKS: Readonly<Record<FixedPackId, readonly CardDefinitionId[]>> = {
  'tw-fixed-1': [
    'tw-181', // Saruman
    'tw-175', // Pallando
    'tw-120', // Aragorn II
    'tw-143', // Elladan
    'tw-119', // Annalena
    'tw-134', // Boromir II
    'tw-167', // Kíli
    'tw-311', // Rangers of the North
    'tw-277', // Men of Anórien
    'tw-243', // Gates of Morning
    'tw-28', // Doors of Night
    'tw-378', // Bree
    'tw-412', // Minas Tirith
    'tw-404', // Isengard
    'tw-436', // Weathertop
    'tw-428', // The Lonely Mountain
    'tw-415', // Mount Gram
    'tw-373', // Bandit Lair
    'tw-431', // The Wind Throne
    'tw-421', // Rivendell
    'tw-421', // Rivendell
    'tw-399', // Grey Havens
    'tw-408', // Lórien
    'tw-393', // Edhellond
  ] as string[] as CardDefinitionId[],
  'tw-fixed-2': [
    'tw-178', // Radagast
    'tw-117', // Alatar
    'tw-136', // Celeborn
    'tw-144', // Elrohir
    'tw-179', // Robin Smallburrow
    'tw-116', // Adrazar
    'tw-182', // Théoden
    'tw-317', // Riders of Rohan
    'tw-352', // Tower Guard of Minas Tirith
    'tw-243', // Gates of Morning
    'tw-28', // Doors of Night
    'tw-394', // Edoras
    'tw-412', // Minas Tirith
    'tw-413', // Moria
    'tw-372', // Bag End
    'tw-420', // Rhosgobel
    'tw-415', // Mount Gram
    'tw-373', // Bandit Lair
    'tw-431', // The Wind Throne
    'tw-421', // Rivendell
    'tw-421', // Rivendell
    'tw-399', // Grey Havens
    'tw-408', // Lórien
    'tw-393', // Edhellond
  ] as string[] as CardDefinitionId[],
  'tw-fixed-3': [
    'tw-178', // Radagast
    'tw-156', // Gandalf
    'tw-124', // Bard Bowman
    'tw-176', // Peath
    'tw-161', // Glorfindel II
    'tw-149', // Faramir
    'tw-167', // Kíli
    'tw-211', // Dunlendings
    'tw-310', // Rangers of Ithilien
    'tw-243', // Gates of Morning
    'tw-28', // Doors of Night
    'tw-390', // Dunnish Clan-hold
    'tw-413', // Moria
    'tw-436', // Weathertop
    'tw-420', // Rhosgobel
    'tw-398', // Goblin-gate
    'tw-422', // Ruined Signal Tower
    'tw-431', // The Wind Throne
    'tw-421', // Rivendell
    'tw-421', // Rivendell
    'tw-399', // Grey Havens
    'tw-408', // Lórien
    'tw-393', // Edhellond
    'tw-400', // Henneth Annûn
  ] as string[] as CardDefinitionId[],
  'tw-fixed-4': [
    'tw-117', // Alatar
    'tw-181', // Saruman
    'tw-127', // Beregond
    'tw-126', // Beorn
    'tw-124', // Bard Bowman
    'tw-159', // Gimli
    'tw-119', // Annalena
    'tw-261', // Iron Hill Dwarves
    'tw-197', // Beornings
    'tw-243', // Gates of Morning
    'tw-28', // Doors of Night
    'tw-422', // Ruined Signal Tower
    'tw-436', // Weathertop
    'tw-413', // Moria
    'tw-404', // Isengard
    'tw-403', // Iron Hill Dwarf-hold
    'tw-398', // Goblin-gate
    'tw-376', // Beorn’s House
    'tw-431', // The Wind Throne
    'tw-421', // Rivendell
    'tw-421', // Rivendell
    'tw-399', // Grey Havens
    'tw-408', // Lórien
    'tw-393', // Edhellond
  ] as string[] as CardDefinitionId[],
  'tw-fixed-5': [
    'tw-156', // Gandalf
    'tw-175', // Pallando
    'tw-158', // Gildor Inglorion
    'tw-179', // Robin Smallburrow
    'tw-148', // Erkenbrand
    'tw-184', // Thranduil
    'tw-134', // Boromir II
    'tw-228', // Ents of Fangorn
    'tw-367', // Wood-elves
    'tw-243', // Gates of Morning
    'tw-28', // Doors of Night
    'tw-373', // Bandit Lair
    'tw-436', // Weathertop
    'tw-437', // Wellinghall
    'tw-375', // Barrow-downs
    'tw-372', // Bag End
    'tw-428', // The Lonely Mountain
    'tw-432', // Thranduil’s Halls
    'tw-431', // The Wind Throne
    'tw-421', // Rivendell
    'tw-421', // Rivendell
    'tw-399', // Grey Havens
    'tw-408', // Lórien
    'tw-393', // Edhellond
  ] as string[] as CardDefinitionId[],
  'le-fixed-1': [
    'le-52', // Dwar the Ringwraith
    'le-58', // The Witch-king
    'le-31', // Orc Captain
    'le-28', // Odoacer
    'le-12', // Grishnákh
    'le-34', // Orc Tracker
    'le-35', // Orc Veteran
    'le-295', // Woodmen
    'le-265', // Goblins of Goblin-gate
    'le-319', // Magic Ring of Guile
    'le-315', // The Least of Gold Rings
    'le-235', // Sudden Call
    'le-414', // Woodmen-town
    'le-378', // Goblin-gate
    'le-408', // Thranduil’s Halls
    'le-363', // Dale
    'le-353', // Barrow-downs
    'le-390', // Minas Morgul
    'le-367', // Dol Guldur
    'le-359', // Carn Dûm
    'le-374', // Geann a-Lisch
    'le-352', // Barad-dûr
    'le-373', // Ettenmoors
    'le-360', // Caves of Ûlund
  ] as string[] as CardDefinitionId[],
  'le-fixed-2': [
    'le-53', // Hoarmûrath the Ringwraith
    'le-58', // The Witch-king
    'le-11', // Gorbag
    'le-27', // Nevido Smôd
    'le-25', // Muzgash
    'le-34', // Orc Tracker
    'le-35', // Orc Veteran
    'le-264', // Easterlings
    'le-276', // Orcs of Gundabad
    'le-317', // Magic Ring of Enigma
    'le-315', // The Least of Gold Rings
    'le-235', // Sudden Call
    'le-371', // Easterling Camp
    'le-395', // Mount Gundabad
    'le-391', // Minas Tirith
    'le-410', // Vale of Erech
    'le-387', // The Lonely Mountain
    'le-413', // The Wind Throne
    'le-390', // Minas Morgul
    'le-367', // Dol Guldur
    'le-359', // Carn Dûm
    'le-374', // Geann a-Lisch
    'le-352', // Barad-dûr
    'le-373', // Ettenmoors
  ] as string[] as CardDefinitionId[],
  'le-fixed-3': [
    'le-55', // Khamûl the Ringwraith
    'le-51', // Akhôrahil the Ringwraith
    'le-32', // Orc Chieftain
    'le-1', // Asternak
    'le-17', // Jerrek
    'le-34', // Orc Tracker
    'le-35', // Orc Veteran
    'le-292', // Variags of Khand
    'le-266', // Grey Mountain Goblins
    'le-321', // Magic Ring of Savagery
    'le-315', // The Least of Gold Rings
    'le-235', // Sudden Call
    'le-411', // Variag Camp
    'le-379', // Gondmaeglom
    'le-391', // Minas Tirith
    'le-410', // Vale of Erech
    'le-387', // The Lonely Mountain
    'le-380', // Haudh-in-Gwanûr
    'le-390', // Minas Morgul
    'le-367', // Dol Guldur
    'le-359', // Carn Dûm
    'le-374', // Geann a-Lisch
    'le-352', // Barad-dûr
    'le-373', // Ettenmoors
  ] as string[] as CardDefinitionId[],
  'le-fixed-4': [
    'le-56', // Ren the Ringwraith
    'le-50', // Adûnaphel the Ringwraith
    'le-39', // Shagrat
    'le-19', // Layos
    'le-23', // Luitprand
    'le-34', // Orc Tracker
    'le-35', // Orc Veteran
    'le-271', // Men of Dorwinion
    'le-277', // Orcs of Mirkwood
    'le-318', // Magic Ring of Fury
    'le-315', // The Least of Gold Rings
    'le-235', // Sudden Call
    'le-403', // Shrel-Kain
    'le-401', // Sarn Goriwing
    'le-391', // Minas Tirith
    'le-410', // Vale of Erech
    'le-392', // Moria
    'le-357', // Buhr Widu
    'le-390', // Minas Morgul
    'le-367', // Dol Guldur
    'le-359', // Carn Dûm
    'le-374', // Geann a-Lisch
    'le-352', // Barad-dûr
    'le-373', // Ettenmoors
  ] as string[] as CardDefinitionId[],
  'le-fixed-5': [
    'le-57', // Ûvatha the Ringwraith
    'le-54', // Indûr the Ringwraith
    'le-45', // Troll-chief
    'le-37', // Pon Opar
    'le-36', // Ostisen
    'le-34', // Orc Tracker
    'le-35', // Orc Veteran
    'le-287', // Southrons
    'le-278', // Orcs of Moria
    'le-320', // Magic Ring of Lies
    'le-315', // The Least of Gold Rings
    'le-235', // Sudden Call
    'le-404', // Southron Oasis
    'le-392', // Moria
    'le-408', // Thranduil’s Halls
    'le-363', // Dale
    'le-417', // Zarak Dûm
    'le-390', // Minas Morgul
    'le-367', // Dol Guldur
    'le-359', // Carn Dûm
    'le-374', // Geann a-Lisch
    'le-352', // Barad-dûr
    'le-373', // Ettenmoors
    'le-360', // Caves of Ûlund
  ] as string[] as CardDefinitionId[],
};
