import { sql } from 'drizzle-orm';
import {
  pgTable,
  uuid,
  text,
  timestamp,
  jsonb,
  integer,
  index,
  check,
  unique,
} from 'drizzle-orm/pg-core';

export const projects = pgTable(
  'projects',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    title: text('title').notNull(),
    description: text('description').notNull().default(''),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [index('projects_updated_at_idx').on(t.updatedAt.desc())],
);
export const storyFacts = pgTable(
  'story_facts',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'restrict' }),
    title: text('title').notNull(),
    content: text('content').notNull(),
    version: integer('version').notNull().default(1),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    index('story_facts_project_updated_idx').on(
      t.projectId,
      t.updatedAt.desc(),
    ),
    check('story_fact_version_positive', sql`${t.version} > 0`),
  ],
);
export const storyProposals = pgTable(
  'story_proposals',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    projectId: uuid('project_id')
      .notNull()
      .unique()
      .references(() => projects.id, { onDelete: 'restrict' }),
    brief: jsonb('brief').notNull(),
    content: jsonb('content').notNull(),
    version: integer('version').notNull().default(1),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [check('proposal_version_positive', sql`${t.version} > 0`)],
);
export const generationRuns = pgTable(
  'ai_generation_runs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'restrict' }),
    status: text('status', {
      enum: ['running', 'succeeded', 'failed'],
    }).notNull(),
    provider: text('provider').notNull(),
    model: text('model').notNull(),
    kind: text('kind', {
      enum: ['story_proposal', 'novel_outline', 'novel_chapter'],
    })
      .notNull()
      .default('story_proposal'),
    inputSnapshot: jsonb('input_snapshot'),
    durationMs: integer('duration_ms'),
    errorCode: text('error_code'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
  },
  (t) => [
    index('generation_runs_project_created_idx').on(
      t.projectId,
      t.createdAt.desc(),
    ),
    check(
      'generation_status_valid',
      sql`${t.status} in ('running', 'succeeded', 'failed')`,
    ),
    check(
      'generation_kind_valid',
      sql`${t.kind} in ('story_proposal', 'novel_outline', 'novel_chapter')`,
    ),
  ],
);

export const novelOutlines = pgTable(
  'novel_outlines',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    projectId: uuid('project_id')
      .notNull()
      .unique()
      .references(() => projects.id, { onDelete: 'restrict' }),
    sourceProposalId: uuid('source_proposal_id')
      .notNull()
      .references(() => storyProposals.id, { onDelete: 'restrict' }),
    sourceProposalVersion: integer('source_proposal_version').notNull(),
    sourceProposalContent: jsonb('source_proposal_content').notNull(),
    generationInput: jsonb('generation_input').notNull(),
    content: jsonb('content').notNull(),
    version: integer('version').notNull().default(1),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    check('outline_version_positive', sql`${t.version} > 0`),
    check(
      'outline_source_version_positive',
      sql`${t.sourceProposalVersion} > 0`,
    ),
  ],
);

export const novelChapterTexts = pgTable(
  'novel_chapter_texts',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'restrict' }),
    sourceOutlineId: uuid('source_outline_id')
      .notNull()
      .references(() => novelOutlines.id, { onDelete: 'restrict' }),
    sourceOutlineVersion: integer('source_outline_version').notNull(),
    chapterNumber: integer('chapter_number').notNull(),
    sourceProposalId: uuid('source_proposal_id')
      .notNull()
      .references(() => storyProposals.id, { onDelete: 'restrict' }),
    sourceProposalVersion: integer('source_proposal_version').notNull(),
    sourceSnapshot: jsonb('source_snapshot').notNull(),
    content: jsonb('content').notNull(),
    version: integer('version').notNull().default(1),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    unique('chapter_text_identity_unique').on(
      t.projectId,
      t.sourceOutlineId,
      t.sourceOutlineVersion,
      t.chapterNumber,
    ),
    check('chapter_text_version_positive', sql`${t.version} > 0`),
    check(
      'chapter_text_outline_version_positive',
      sql`${t.sourceOutlineVersion} > 0`,
    ),
    check(
      'chapter_text_proposal_version_positive',
      sql`${t.sourceProposalVersion} > 0`,
    ),
    check(
      'chapter_text_number_valid',
      sql`${t.chapterNumber} between 1 and 20`,
    ),
  ],
);
