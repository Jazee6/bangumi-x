CREATE TABLE `poster_mirror` (
	`source_url` text PRIMARY KEY NOT NULL,
	`object_key` text NOT NULL,
	`mirrored_at` integer NOT NULL
);
--> statement-breakpoint
DROP INDEX `progress_user_stage_updated_subject_idx`;--> statement-breakpoint
DROP INDEX `progress_user_updated_subject_idx`;--> statement-breakpoint
CREATE INDEX `progress_user_stage_created_subject_idx` ON `progress` (`user_id`,`stage`,`created_at`,`subject_id`);--> statement-breakpoint
CREATE INDEX `progress_user_created_subject_idx` ON `progress` (`user_id`,`created_at`,`subject_id`);--> statement-breakpoint
CREATE INDEX `public_entity_directory_seed_cursor_idx` ON `public_entity_directory` (`resource_type`,`discovery_source`,`first_discovered_at`,`external_id`);--> statement-breakpoint
CREATE INDEX `session_expires_at_idx` ON `session` (`expires_at`);--> statement-breakpoint
CREATE INDEX `verification_expires_at_idx` ON `verification` (`expires_at`);