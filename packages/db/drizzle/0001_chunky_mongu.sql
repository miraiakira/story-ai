CREATE TABLE "novel_outlines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"source_proposal_id" uuid NOT NULL,
	"source_proposal_version" integer NOT NULL,
	"source_proposal_content" jsonb NOT NULL,
	"generation_input" jsonb NOT NULL,
	"content" jsonb NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "novel_outlines_project_id_unique" UNIQUE("project_id"),
	CONSTRAINT "outline_version_positive" CHECK ("novel_outlines"."version" > 0),
	CONSTRAINT "outline_source_version_positive" CHECK ("novel_outlines"."source_proposal_version" > 0)
);
--> statement-breakpoint
ALTER TABLE "ai_generation_runs" ADD COLUMN "kind" text DEFAULT 'story_proposal' NOT NULL;--> statement-breakpoint
ALTER TABLE "ai_generation_runs" ADD COLUMN "input_snapshot" jsonb;--> statement-breakpoint
ALTER TABLE "novel_outlines" ADD CONSTRAINT "novel_outlines_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "novel_outlines" ADD CONSTRAINT "novel_outlines_source_proposal_id_story_proposals_id_fk" FOREIGN KEY ("source_proposal_id") REFERENCES "public"."story_proposals"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_generation_runs" ADD CONSTRAINT "generation_kind_valid" CHECK ("ai_generation_runs"."kind" in ('story_proposal', 'novel_outline'));