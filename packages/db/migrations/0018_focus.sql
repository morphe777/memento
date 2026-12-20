CREATE TABLE `month_focus` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`created_by` text DEFAULT 'me' NOT NULL,
	`month` text NOT NULL,
	`pins` text,
	`cap` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `month_focus_month_uq` ON `month_focus` (`month`);--> statement-breakpoint
ALTER TABLE `week_plan` ADD `pins` text;