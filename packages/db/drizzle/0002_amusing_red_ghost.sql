CREATE TABLE "novel_chapter_texts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"source_outline_id" uuid NOT NULL,
	"source_outline_version" integer NOT NULL,
	"chapter_number" integer NOT NULL,
	"source_proposal_id" uuid NOT NULL,
	"source_proposal_version" integer NOT NULL,
	"source_snapshot" jsonb NOT NULL,
	"content" jsonb NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chapter_text_identity_unique" UNIQUE("project_id","source_outline_id","source_outline_version","chapter_number"),
	CONSTRAINT "chapter_text_version_positive" CHECK ("novel_chapter_texts"."version" > 0),
	CONSTRAINT "chapter_text_outline_version_positive" CHECK ("novel_chapter_texts"."source_outline_version" > 0),
	CONSTRAINT "chapter_text_proposal_version_positive" CHECK ("novel_chapter_texts"."source_proposal_version" > 0),
	CONSTRAINT "chapter_text_number_valid" CHECK ("novel_chapter_texts"."chapter_number" between 1 and 20)
);
--> statement-breakpoint
ALTER TABLE "ai_generation_runs" DROP CONSTRAINT "generation_kind_valid";--> statement-breakpoint
ALTER TABLE "novel_chapter_texts" ADD CONSTRAINT "novel_chapter_texts_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "novel_chapter_texts" ADD CONSTRAINT "novel_chapter_texts_source_outline_id_novel_outlines_id_fk" FOREIGN KEY ("source_outline_id") REFERENCES "public"."novel_outlines"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "novel_chapter_texts" ADD CONSTRAINT "novel_chapter_texts_source_proposal_id_story_proposals_id_fk" FOREIGN KEY ("source_proposal_id") REFERENCES "public"."story_proposals"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_generation_runs" ADD CONSTRAINT "generation_kind_valid" CHECK ("ai_generation_runs"."kind" in ('story_proposal', 'novel_outline', 'novel_chapter'));