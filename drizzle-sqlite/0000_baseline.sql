CREATE TABLE `analytics_snapshots` (
	`id` text PRIMARY KEY NOT NULL,
	`job_id` text NOT NULL,
	`captured_at` integer NOT NULL,
	`metrics` text,
	`error` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `analytics_snapshots_job_id_idx` ON `analytics_snapshots` (`job_id`);--> statement-breakpoint
CREATE TABLE `app_settings` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `blog_claps` (
	`post_id` text NOT NULL,
	`visitor_hash` text NOT NULL,
	`count` integer DEFAULT 0 NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`post_id`, `visitor_hash`),
	FOREIGN KEY (`post_id`) REFERENCES `blog_posts`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `blog_posts` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`status` text DEFAULT 'researching' NOT NULL,
	`error` text,
	`topic_input` text,
	`notes` text,
	`use_research` integer DEFAULT true NOT NULL,
	`research` text,
	`candidates` text,
	`selected_topic` text,
	`outline` text,
	`seo_report` text,
	`qa_report` text,
	`title` text,
	`slug` text,
	`meta_description` text,
	`keyword` text,
	`body_md` text,
	`cover_image_url` text,
	`cover_alt` text,
	`sources` text,
	`published_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `blog_posts_user_id_idx` ON `blog_posts` (`user_id`);--> statement-breakpoint
CREATE INDEX `blog_posts_status_idx` ON `blog_posts` (`status`);--> statement-breakpoint
CREATE UNIQUE INDEX `blog_posts_user_slug_unique` ON `blog_posts` (`user_id`,`slug`);--> statement-breakpoint
CREATE TABLE `blog_views` (
	`id` text PRIMARY KEY NOT NULL,
	`post_id` text NOT NULL,
	`viewed_at` integer NOT NULL,
	`visitor_hash` text NOT NULL,
	`source` text DEFAULT 'Direct' NOT NULL,
	`referrer_host` text,
	`country` text,
	`device` text DEFAULT 'desktop' NOT NULL,
	FOREIGN KEY (`post_id`) REFERENCES `blog_posts`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `blog_views_post_time_idx` ON `blog_views` (`post_id`,`viewed_at`);--> statement-breakpoint
CREATE INDEX `blog_views_dedupe_idx` ON `blog_views` (`post_id`,`visitor_hash`,`viewed_at`);--> statement-breakpoint
CREATE TABLE `social_connections` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`platform` text NOT NULL,
	`access_token` text NOT NULL,
	`refresh_token` text,
	`expires_at` integer,
	`platform_account_id` text NOT NULL,
	`platform_account_name` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `social_connections_user_id_idx` ON `social_connections` (`user_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `social_connections_user_id_platform_unique` ON `social_connections` (`user_id`,`platform`);--> statement-breakpoint
CREATE TABLE `users` (
	`id` text PRIMARY KEY NOT NULL,
	`email` text NOT NULL,
	`name` text,
	`brand_slug` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `users_email_unique` ON `users` (`email`);--> statement-breakpoint
CREATE UNIQUE INDEX `users_brand_slug_unique` ON `users` (`brand_slug`);