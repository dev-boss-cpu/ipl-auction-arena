// Season-configurable auction rules. Money in lakh.
// Sources: IPL Player Regulations 2025-27 (iplt20.com), IPL 2026 auction reporting (ESPNcricinfo, Wisden).

export interface IncrementSlab { upToLakh: number; stepLakh: number } // applies while current bid < upToLakh

export interface SeasonRules {
  season: number;
  label: string;
  maxSquad: number;
  minSquad: number;
  maxOverseas: number;
  maxOverseasInXI: number;
  minBidLakh: number;                  // lowest base price / reserve
  basePriceSlabsLakh: number[];
  increments: IncrementSlab[];
  salaryCapLakh: number;               // total salary cap (purse + performance pay + match fees) — NOT the auction purse
  fullPurseLakh: number;               // mega-auction purse
  overseasMaxFeeLakh: number | null;   // mini-auction max fee paid to overseas players; excess goes to BCCI, full bid still deducted
  matchFeeLakh: number;
  impactPlayer: boolean;
  rtmInMiniAuction: boolean;
}

export const RULES_2026: SeasonRules = {
  season: 2026,
  label: 'IPL 2026 (mini-auction, 16 Dec 2025, Abu Dhabi)',
  maxSquad: 25,
  minSquad: 18,
  maxOverseas: 8,
  maxOverseasInXI: 4,
  minBidLakh: 30,
  basePriceSlabsLakh: [30, 40, 50, 75, 100, 125, 150, 200],
  // Ladder: 5L below 1 Cr, 10L from 1-2 Cr, 20L from 2 Cr. Every published 2026 price above 2 Cr is a
  // multiple of 20L (e.g. 25.20, 14.20, 9.20, 8.60, 7.20), so the 25L slab used at the 2025 mega auction
  // above 5 Cr was not applied in Dec 2025. Configurable per season / per room (incrementOverrideLakh).
  increments: [
    { upToLakh: 100, stepLakh: 5 },
    { upToLakh: 200, stepLakh: 10 },
    { upToLakh: Number.POSITIVE_INFINITY, stepLakh: 20 },
  ],
  salaryCapLakh: 15100,
  fullPurseLakh: 12000,
  overseasMaxFeeLakh: 1800,
  matchFeeLakh: 7.5,
  impactPlayer: true,
  rtmInMiniAuction: false,
};

export const SEASON_RULES: Record<number, SeasonRules> = { 2026: RULES_2026 };

/** Step to the next valid bid from the current bid (official slab ladder). */
export function incrementFor(currentLakh: number, rules: SeasonRules, overrideStepLakh?: number | null): number {
  if (overrideStepLakh && overrideStepLakh > 0) return overrideStepLakh;
  for (const s of rules.increments) if (currentLakh < s.upToLakh) return s.stepLakh;
  return rules.increments[rules.increments.length - 1].stepLakh;
}

/** Next valid bid. If no bid yet, the opening bid is the base price. */
export function nextBid(currentLakh: number | null, baseLakh: number, rules: SeasonRules, overrideStepLakh?: number | null): number {
  if (currentLakh == null) return baseLakh;
  const step = incrementFor(currentLakh, rules, overrideStepLakh);
  const raw = currentLakh + step;
  // Off-ladder base prices (e.g. 1.25 cr) round up to the nearest clean step.
  return Math.ceil(raw / step) * step;
}

/** Amount the player actually receives (overseas max-fee rule) vs amount deducted from the purse. */
export function playerFee(bidLakh: number, overseas: boolean, rules: SeasonRules): { purseDeduction: number; playerReceives: number; toBcciWelfare: number } {
  if (overseas && rules.overseasMaxFeeLakh != null && bidLakh > rules.overseasMaxFeeLakh) {
    return { purseDeduction: bidLakh, playerReceives: rules.overseasMaxFeeLakh, toBcciWelfare: bidLakh - rules.overseasMaxFeeLakh };
  }
  return { purseDeduction: bidLakh, playerReceives: bidLakh, toBcciWelfare: 0 };
}

export function formatLakh(lakh: number | null | undefined): string {
  if (lakh == null) return 'Data unavailable';
  if (lakh >= 100) {
    const cr = lakh / 100;
    return `₹${Number.isInteger(cr) ? cr : cr.toFixed(2).replace(/0$/, '')} Cr`;
  }
  return `₹${lakh} L`;
}

export interface SquadState { size: number; overseas: number; purseLakh: number }

export type BidRejection =
  | 'AUCTION_NOT_ACTIVE' | 'NOT_ON_PLAYER' | 'ALREADY_HIGHEST' | 'STALE_AMOUNT' | 'INSUFFICIENT_PURSE'
  | 'SQUAD_FULL' | 'OVERSEAS_LIMIT' | 'RESERVE_FOR_MIN_SQUAD' | 'TEAM_PASSED' | 'NOT_YOUR_TEAM' | 'RATE_LIMITED' | 'PAUSED';

/**
 * Validate that a franchise may legally bid `amountLakh` for a player.
 * Includes the "can it still complete a legal squad afterwards" check:
 * after buying, it must hold enough to buy (minSquad - newSize) more players at the minimum bid.
 */
export function validateBid(squad: SquadState, playerOverseas: boolean, amountLakh: number, rules: SeasonRules, opts?: { maxSquad?: number; maxOverseas?: number }): BidRejection | null {
  const maxSquad = opts?.maxSquad ?? rules.maxSquad;
  const maxOverseas = opts?.maxOverseas ?? rules.maxOverseas;
  if (squad.size >= maxSquad) return 'SQUAD_FULL';
  if (playerOverseas && squad.overseas >= maxOverseas) return 'OVERSEAS_LIMIT';
  if (amountLakh > squad.purseLakh) return 'INSUFFICIENT_PURSE';
  const stillNeeded = Math.max(0, rules.minSquad - (squad.size + 1));
  if (squad.purseLakh - amountLakh < stillNeeded * rules.minBidLakh) return 'RESERVE_FOR_MIN_SQUAD';
  return null;
}

/** Maximum legal bid a team can make right now. */
export function maxLegalBid(squad: SquadState, rules: SeasonRules): number {
  const stillNeeded = Math.max(0, rules.minSquad - (squad.size + 1));
  return Math.max(0, squad.purseLakh - stillNeeded * rules.minBidLakh);
}

export const REJECTION_TEXT: Record<BidRejection, string> = {
  AUCTION_NOT_ACTIVE: 'No player is under the hammer right now.',
  NOT_ON_PLAYER: 'That bid was for a different player.',
  ALREADY_HIGHEST: 'You already hold the highest bid.',
  STALE_AMOUNT: 'Another bid landed first — the price has moved.',
  INSUFFICIENT_PURSE: 'Not enough purse remaining.',
  SQUAD_FULL: 'Squad is full (25 players).',
  OVERSEAS_LIMIT: 'Overseas limit reached (8 players).',
  RESERVE_FOR_MIN_SQUAD: 'Bid would leave too little purse to complete the minimum squad of 18.',
  TEAM_PASSED: 'You have withdrawn from this player.',
  NOT_YOUR_TEAM: 'You do not control that franchise.',
  RATE_LIMITED: 'Too many bids — slow down.',
  PAUSED: 'The auction is paused by the host.',
};
