// Core domain types shared by ingestion, server, AI engine and web client.
// Money is always stored as integer LAKH (1 crore = 100 lakh) to avoid float errors.

export type TeamCode = 'CSK' | 'DC' | 'GT' | 'KKR' | 'LSG' | 'MI' | 'PBKS' | 'RR' | 'RCB' | 'SRH';
export type Role = 'BAT' | 'WK' | 'AR' | 'BOWL' | 'UNKNOWN';
export type BowlStyle = 'RF' | 'RM' | 'LF' | 'OB' | 'LB' | 'SLA' | 'LWS';
export type BowlType = 'pace' | 'spin';

export type Classification =
  | 'Opening batter' | 'Top-order batter' | 'Middle-order batter' | 'Finisher' | 'Wicketkeeper-batter'
  | 'Batting all-rounder' | 'Bowling all-rounder' | 'Fast bowler' | 'Swing bowler' | 'Death-over specialist'
  | 'Leg spinner' | 'Off spinner' | 'Left-arm spinner' | 'Mystery spinner';

export interface PhaseBat { runs: number; balls: number; outs: number; sr: number | null }
export interface PhaseBowl { balls: number; runs: number; wkts: number; econ: number | null }

export interface BattingStats {
  matches: number; innings: number; notOuts: number; runs: number; balls: number;
  average: number | null; strikeRate: number | null; highest: number; highestNotOut: boolean;
  hundreds: number; fifties: number; fours: number; sixes: number; ducks: number;
  phases: { powerplay: PhaseBat; middle: PhaseBat; death: PhaseBat };
  vsPace: PhaseBat | null; vsSpin: PhaseBat | null;
}

export interface BowlingStats {
  matches: number; innings: number; balls: number; overs: string; runs: number; wickets: number;
  average: number | null; economy: number | null; strikeRate: number | null;
  best: string | null; fourW: number; fiveW: number; dots: number;
  phases: { powerplay: PhaseBowl; middle: PhaseBowl; death: PhaseBowl };
  vsLeftHand: PhaseBowl | null; vsRightHand: PhaseBowl | null;
}

export interface FieldingStats { catches: number; stumpings: number; runOuts: number }

export interface SeasonLine {
  season: number; team: string; matches: number;
  runs: number; balls: number; outs: number; sr: number | null; avg: number | null;
  wkts: number; bowlBalls: number; bowlRuns: number; econ: number | null;
}

export interface InningsLine { date: string; opponent: string; runs: number; balls: number; out: boolean }
export interface SpellLine { date: string; opponent: string; balls: number; runs: number; wkts: number }

export interface Auction2026Record {
  status: 'retained' | 'sold' | 'unsold';
  team: TeamCode | null;
  basePriceLakh: number | null;
  priceLakh: number | null;
  set: string | null;
  order: number | null;
  underbidder: TeamCode | null;
  traded?: boolean;
}

export interface Player {
  id: string;
  name: string;
  cricsheetName: string | null;
  country: string;
  overseas: boolean;
  capped: boolean | null;
  role: Role;
  battingHand: 'R' | 'L' | null;
  bowlingStyle: BowlStyle | null;
  bowlType: BowlType | null;
  classifications: Classification[];
  tags: string[];
  dob: string | null;
  age: number | null;
  photoUrl: string | null;
  currentTeam: TeamCode | null;
  previousTeams: string[];
  batting: BattingStats | null;
  bowling: BowlingStats | null;
  fielding: FieldingStats | null;
  seasons: SeasonLine[];
  last10Innings: InningsLine[];
  last10Spells: SpellLine[];
  availability: { status: 'available' | 'released' | 'unavailable'; note?: string };
  auction2026: Auction2026Record | null;
  meta: { sources: string[]; lastUpdated: string; confidence: 'high' | 'medium' | 'low'; completeness: number; notes: string[] };
}

export interface PlayerDatabase {
  generatedAt: string;
  dataThrough: string;
  sources: { name: string; url: string; license?: string; retrieved: string }[];
  players: Player[];
}

export interface TeamSeed {
  code: TeamCode;
  purseLakh: number;           // auction purse available before the auction
  retained: string[];          // player ids
}

export interface AuctionCatalogueEntry {
  playerId: string;
  set: string;
  order: number;
  basePriceLakh: number;
  accelerated: boolean;
}
