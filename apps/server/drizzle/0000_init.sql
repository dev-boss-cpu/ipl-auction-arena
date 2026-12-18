CREATE TABLE "ai_franchise_strategies" (
	"franchise" text PRIMARY KEY NOT NULL,
	"personality" text NOT NULL,
	"identity" jsonb NOT NULL,
	"description" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "auction_events" (
	"room_code" text NOT NULL,
	"event_id" integer NOT NULL,
	"type" text NOT NULL,
	"at" bigint NOT NULL,
	"payload" jsonb NOT NULL,
	CONSTRAINT "auction_events_room_code_event_id_pk" PRIMARY KEY("room_code","event_id")
);
--> statement-breakpoint
CREATE TABLE "auction_player_pool" (
	"room_code" text NOT NULL,
	"seq" integer NOT NULL,
	"player_id" text NOT NULL,
	"set_name" text NOT NULL,
	"base_price_lakh" integer NOT NULL,
	"round" integer DEFAULT 1 NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	CONSTRAINT "auction_player_pool_room_code_seq_pk" PRIMARY KEY("room_code","seq")
);
--> statement-breakpoint
CREATE TABLE "auction_rooms" (
	"code" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"host_id" text NOT NULL,
	"mode" text NOT NULL,
	"season" integer NOT NULL,
	"status" text NOT NULL,
	"config" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"completed_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "bids" (
	"room_code" text NOT NULL,
	"event_id" integer NOT NULL,
	"lot_seq" integer NOT NULL,
	"franchise" text NOT NULL,
	"amount_lakh" integer NOT NULL,
	"placed_by" text NOT NULL,
	"user_id" text,
	"at" bigint NOT NULL,
	CONSTRAINT "bids_room_code_event_id_pk" PRIMARY KEY("room_code","event_id")
);
--> statement-breakpoint
CREATE TABLE "franchise_ownership" (
	"room_code" text NOT NULL,
	"franchise" text NOT NULL,
	"controller" text NOT NULL,
	"user_id" text,
	CONSTRAINT "franchise_ownership_room_code_franchise_pk" PRIMARY KEY("room_code","franchise")
);
--> statement-breakpoint
CREATE TABLE "franchises" (
	"code" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"home" text NOT NULL,
	"primary_color" text NOT NULL,
	"secondary_color" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "historical_auction_results" (
	"season" integer NOT NULL,
	"player_id" text NOT NULL,
	"status" text NOT NULL,
	"franchise" text,
	"base_price_lakh" integer NOT NULL,
	"price_lakh" integer,
	"underbidder" text,
	"set_name" text,
	"lot_order" integer,
	CONSTRAINT "historical_auction_results_season_player_id_pk" PRIMARY KEY("season","player_id")
);
--> statement-breakpoint
CREATE TABLE "match_simulations" (
	"id" serial PRIMARY KEY NOT NULL,
	"room_code" text NOT NULL,
	"seed" integer NOT NULL,
	"match_id" text NOT NULL,
	"stage" text NOT NULL,
	"home" text NOT NULL,
	"away" text NOT NULL,
	"winner" text,
	"result" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "player_statistics" (
	"player_id" text NOT NULL,
	"season" integer NOT NULL,
	"team" text,
	"matches" integer NOT NULL,
	"runs" integer NOT NULL,
	"balls" integer NOT NULL,
	"outs" integer NOT NULL,
	"wickets" integer NOT NULL,
	"bowl_balls" integer NOT NULL,
	"bowl_runs" integer NOT NULL,
	"detail" jsonb,
	CONSTRAINT "player_statistics_player_id_season_pk" PRIMARY KEY("player_id","season")
);
--> statement-breakpoint
CREATE TABLE "player_valuations" (
	"player_id" text NOT NULL,
	"as_of_season" integer NOT NULL,
	"rating" integer NOT NULL,
	"estimated_value_lakh" integer NOT NULL,
	"recommended_max_lakh" integer NOT NULL,
	"demand" text NOT NULL,
	"popularity" integer NOT NULL,
	"components" jsonb NOT NULL,
	"computed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "player_valuations_player_id_as_of_season_pk" PRIMARY KEY("player_id","as_of_season")
);
--> statement-breakpoint
CREATE TABLE "players" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"cricsheet_name" text,
	"country" text NOT NULL,
	"overseas" boolean NOT NULL,
	"capped" boolean,
	"role" text NOT NULL,
	"batting_hand" text,
	"bowling_style" text,
	"classifications" jsonb NOT NULL,
	"dob" text,
	"photo_url" text,
	"current_team" text,
	"previous_teams" jsonb NOT NULL,
	"availability" jsonb NOT NULL,
	"source" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "purchased_players" (
	"room_code" text NOT NULL,
	"player_id" text NOT NULL,
	"franchise" text NOT NULL,
	"price_lakh" integer NOT NULL,
	"lot_seq" integer NOT NULL,
	"winning_bid_event_id" integer NOT NULL,
	"sold_event_id" integer NOT NULL,
	CONSTRAINT "purchased_players_room_code_player_id_pk" PRIMARY KEY("room_code","player_id")
);
--> statement-breakpoint
CREATE TABLE "retained_players" (
	"season" integer NOT NULL,
	"franchise" text NOT NULL,
	"player_id" text NOT NULL,
	"traded" boolean DEFAULT false NOT NULL,
	CONSTRAINT "retained_players_season_player_id_pk" PRIMARY KEY("season","player_id")
);
--> statement-breakpoint
CREATE TABLE "room_participants" (
	"room_code" text NOT NULL,
	"user_id" text NOT NULL,
	"display_name" text NOT NULL,
	"is_host" boolean DEFAULT false NOT NULL,
	"joined_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "room_participants_room_code_user_id_pk" PRIMARY KEY("room_code","user_id")
);
--> statement-breakpoint
CREATE TABLE "squad_composition" (
	"room_code" text NOT NULL,
	"franchise" text NOT NULL,
	"player_id" text NOT NULL,
	"acquired" text NOT NULL,
	"price_lakh" integer,
	CONSTRAINT "squad_composition_room_code_player_id_pk" PRIMARY KEY("room_code","player_id")
);
--> statement-breakpoint
CREATE TABLE "tournament_standings" (
	"room_code" text NOT NULL,
	"seed" integer NOT NULL,
	"franchise" text NOT NULL,
	"played" integer NOT NULL,
	"won" integer NOT NULL,
	"lost" integer NOT NULL,
	"points" integer NOT NULL,
	"nrr" real NOT NULL,
	"position" integer NOT NULL,
	CONSTRAINT "tournament_standings_room_code_seed_franchise_pk" PRIMARY KEY("room_code","seed","franchise")
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" text PRIMARY KEY NOT NULL,
	"display_name" text NOT NULL,
	"provider" text DEFAULT 'guest' NOT NULL,
	"token_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "ai_franchise_strategies" ADD CONSTRAINT "ai_franchise_strategies_franchise_franchises_code_fk" FOREIGN KEY ("franchise") REFERENCES "public"."franchises"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "auction_events" ADD CONSTRAINT "auction_events_room_code_auction_rooms_code_fk" FOREIGN KEY ("room_code") REFERENCES "public"."auction_rooms"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "auction_player_pool" ADD CONSTRAINT "auction_player_pool_room_code_auction_rooms_code_fk" FOREIGN KEY ("room_code") REFERENCES "public"."auction_rooms"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "franchise_ownership" ADD CONSTRAINT "franchise_ownership_room_code_auction_rooms_code_fk" FOREIGN KEY ("room_code") REFERENCES "public"."auction_rooms"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "franchise_ownership" ADD CONSTRAINT "franchise_ownership_franchise_franchises_code_fk" FOREIGN KEY ("franchise") REFERENCES "public"."franchises"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "historical_auction_results" ADD CONSTRAINT "historical_auction_results_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "player_statistics" ADD CONSTRAINT "player_statistics_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "player_valuations" ADD CONSTRAINT "player_valuations_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "retained_players" ADD CONSTRAINT "retained_players_franchise_franchises_code_fk" FOREIGN KEY ("franchise") REFERENCES "public"."franchises"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "retained_players" ADD CONSTRAINT "retained_players_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "room_participants" ADD CONSTRAINT "room_participants_room_code_auction_rooms_code_fk" FOREIGN KEY ("room_code") REFERENCES "public"."auction_rooms"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "events_by_type" ON "auction_events" USING btree ("room_code","type");--> statement-breakpoint
CREATE UNIQUE INDEX "one_amount_per_lot" ON "bids" USING btree ("room_code","lot_seq","amount_lakh");--> statement-breakpoint
CREATE UNIQUE INDEX "one_team_per_user" ON "franchise_ownership" USING btree ("room_code","user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "match_per_run" ON "match_simulations" USING btree ("room_code","seed","match_id");