ALTER TABLE `project` ADD `short_name` text;--> statement-breakpoint
ALTER TABLE `project` ADD `vault_path` text;--> statement-breakpoint
ALTER TABLE `project` ADD `month_bonus` integer DEFAULT false NOT NULL;