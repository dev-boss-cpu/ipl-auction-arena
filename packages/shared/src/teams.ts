import type { TeamCode } from './types';

export type AIPersonality = 'aggressive' | 'analytical' | 'conservative' | 'tactical' | 'opportunistic';

export interface TeamInfo {
  code: TeamCode;
  name: string;
  short: string;
  city: string;
  home: string;
  primary: string;   // brand-inspired colours (no logos are bundled)
  secondary: string;
  personality: AIPersonality;
  /** Strategic identity used by the AI engine (0..1 knobs). */
  identity: {
    aggression: number;       // willingness to overpay for priority targets
    youthBias: number;        // preference for younger players
    spinBias: number;         // home-ground spin friendliness
    starPower: number;        // appetite for marquee names
    patience: number;         // waits for later sets / bargains
  };
  description: string;
}

export const TEAMS: Record<TeamCode, TeamInfo> = {
  CSK: { code: 'CSK', name: 'Chennai Super Kings', short: 'CSK', city: 'Chennai', home: 'MA Chidambaram Stadium', primary: '#F9CD05', secondary: '#0B4EA2', personality: 'analytical',
    identity: { aggression: 0.55, youthBias: 0.45, spinBias: 0.85, starPower: 0.5, patience: 0.6 }, description: 'Value-driven, spin-friendly squad building; trusts experience but now investing in young Indian talent.' },
  DC: { code: 'DC', name: 'Delhi Capitals', short: 'DC', city: 'Delhi', home: 'Arun Jaitley Stadium', primary: '#17449B', secondary: '#EF1B23', personality: 'tactical',
    identity: { aggression: 0.5, youthBias: 0.6, spinBias: 0.5, starPower: 0.45, patience: 0.55 }, description: 'Fills specific holes, quick to pivot when a target goes elsewhere.' },
  GT: { code: 'GT', name: 'Gujarat Titans', short: 'GT', city: 'Ahmedabad', home: 'Narendra Modi Stadium', primary: '#1B2133', secondary: '#B9975B', personality: 'conservative',
    identity: { aggression: 0.35, youthBias: 0.4, spinBias: 0.55, starPower: 0.35, patience: 0.75 }, description: 'Disciplined purse management, avoids bidding wars, prizes bowling depth.' },
  KKR: { code: 'KKR', name: 'Kolkata Knight Riders', short: 'KKR', city: 'Kolkata', home: 'Eden Gardens', primary: '#3A225D', secondary: '#B3A123', personality: 'aggressive',
    identity: { aggression: 0.9, youthBias: 0.5, spinBias: 0.7, starPower: 0.85, patience: 0.3 }, description: 'Big-purse hunters who chase marquee all-rounders and mystery spin.' },
  LSG: { code: 'LSG', name: 'Lucknow Super Giants', short: 'LSG', city: 'Lucknow', home: 'BRSABV Ekana Stadium', primary: '#0057E2', secondary: '#A72056', personality: 'aggressive',
    identity: { aggression: 0.7, youthBias: 0.55, spinBias: 0.65, starPower: 0.7, patience: 0.4 }, description: 'Willing to splash on overseas firepower and genuine pace.' },
  MI: { code: 'MI', name: 'Mumbai Indians', short: 'MI', city: 'Mumbai', home: 'Wankhede Stadium', primary: '#004BA0', secondary: '#D1AB3E', personality: 'opportunistic',
    identity: { aggression: 0.45, youthBias: 0.75, spinBias: 0.35, starPower: 0.5, patience: 0.85 }, description: 'Scouts undervalued young talent and pounces late in the auction.' },
  PBKS: { code: 'PBKS', name: 'Punjab Kings', short: 'PBKS', city: 'Mullanpur', home: 'Maharaja Yadavindra Singh Stadium', primary: '#DD1F2D', secondary: '#A7A9AC', personality: 'conservative',
    identity: { aggression: 0.4, youthBias: 0.55, spinBias: 0.4, starPower: 0.4, patience: 0.7 }, description: 'Settled core; bids only for clear needs and protects its purse.' },
  RR: { code: 'RR', name: 'Rajasthan Royals', short: 'RR', city: 'Jaipur', home: 'Sawai Mansingh Stadium', primary: '#EA1A85', secondary: '#254AA5', personality: 'analytical',
    identity: { aggression: 0.5, youthBias: 0.8, spinBias: 0.6, starPower: 0.4, patience: 0.6 }, description: 'Data-led, backs young Indian talent and specialist bowlers.' },
  RCB: { code: 'RCB', name: 'Royal Challengers Bengaluru', short: 'RCB', city: 'Bengaluru', home: 'M Chinnaswamy Stadium', primary: '#EC1C24', secondary: '#2B2A29', personality: 'tactical',
    identity: { aggression: 0.55, youthBias: 0.55, spinBias: 0.3, starPower: 0.6, patience: 0.5 }, description: 'Small-ground specialists: values death bowling and quick runs.' },
  SRH: { code: 'SRH', name: 'Sunrisers Hyderabad', short: 'SRH', city: 'Hyderabad', home: 'Rajiv Gandhi International Stadium', primary: '#F26522', secondary: '#000000', personality: 'opportunistic',
    identity: { aggression: 0.65, youthBias: 0.6, spinBias: 0.45, starPower: 0.55, patience: 0.65 }, description: 'Hyper-aggressive batting identity; hunts power hitters and bargains.' },
};

export const TEAM_CODES = Object.keys(TEAMS) as TeamCode[];

/** Historical franchise names in Cricsheet data → current code (for "previous teams"). */
export const HISTORICAL_TEAM_NAMES: Record<string, string> = {
  'Chennai Super Kings': 'CSK', 'Delhi Capitals': 'DC', 'Delhi Daredevils': 'DC', 'Gujarat Titans': 'GT',
  'Kolkata Knight Riders': 'KKR', 'Lucknow Super Giants': 'LSG', 'Mumbai Indians': 'MI', 'Punjab Kings': 'PBKS',
  'Kings XI Punjab': 'PBKS', 'Rajasthan Royals': 'RR', 'Royal Challengers Bangalore': 'RCB', 'Royal Challengers Bengaluru': 'RCB',
  'Sunrisers Hyderabad': 'SRH', 'Deccan Chargers': 'Deccan Chargers', 'Gujarat Lions': 'Gujarat Lions',
  'Rising Pune Supergiant': 'Rising Pune Supergiant', 'Rising Pune Supergiants': 'Rising Pune Supergiant',
  'Pune Warriors': 'Pune Warriors', 'Kochi Tuskers Kerala': 'Kochi Tuskers Kerala',
};
