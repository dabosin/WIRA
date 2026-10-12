ALTER TABLE "workflow_versions" ALTER COLUMN "version" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "workflow_versions" ALTER COLUMN "published_at" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "workflows" ADD COLUMN "draft_layout" jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "workflows" ADD COLUMN "draft_revision" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "workflow_versions" ADD COLUMN "kind" text NOT NULL;--> statement-breakpoint
ALTER TABLE "workflow_versions" ADD COLUMN "layout" jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "workflow_versions" ADD CONSTRAINT "workflow_versions_kind_check" CHECK ((kind = 'published' and version is not null and published_at is not null) or (kind = 'test' and version is null and published_at is null));