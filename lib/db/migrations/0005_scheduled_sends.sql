CREATE TABLE "scheduled_sends" (
	"id" uuid PRIMARY KEY NOT NULL,
	"account_key" text NOT NULL,
	"sealed" text NOT NULL,
	"body" text NOT NULL,
	"due_at" timestamp with time zone NOT NULL,
	"status" text DEFAULT 'waiting' NOT NULL,
	"problem" text,
	"claimed_at" timestamp with time zone,
	"sent_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "scheduled_sends_account_due_idx" ON "scheduled_sends" USING btree ("account_key","status","due_at");