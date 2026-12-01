CREATE TABLE "story_facts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"title" text NOT NULL,
	"content" text NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "story_fact_version_positive" CHECK ("story_facts"."version" > 0)
);
--> statement-breakpoint
ALTER TABLE "story_facts" ADD CONSTRAINT "story_facts_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "story_facts_project_updated_idx" ON "story_facts" USING btree ("project_id","updated_at" DESC NULLS LAST);