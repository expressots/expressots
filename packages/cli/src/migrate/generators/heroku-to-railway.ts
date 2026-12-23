import fs from "fs";
import path from "path";
import chalk from "chalk";
import type { MigrationOptions } from "../form";
import { writeMigrationScripts } from "./heroku-script";
import {
	loadMigrationTemplate,
	buildMigrationVars,
	logTemplateSource,
} from "./template-loader";

export async function generateHerokuToRailway(
	outputDir: string,
	options: MigrationOptions,
): Promise<void> {
	console.log(chalk.yellow("  Generating Heroku → Railway migration..."));
	const vars = buildMigrationVars(options);

	// Generate railway.json
	const railwayConfig = {
		$schema: "https://railway.app/railway.schema.json",
		build: {
			builder: "NIXPACKS",
		},
		deploy: {
			startCommand: String(vars.startCommand),
			healthcheckPath: "/health",
			healthcheckTimeout: 300,
			restartPolicyType: "ON_FAILURE",
			restartPolicyMaxRetries: 10,
		},
	};

	fs.writeFileSync(
		path.join(outputDir, "railway.json"),
		JSON.stringify(railwayConfig, null, 2),
		"utf-8",
	);
	console.log(chalk.green("    ✓ Created railway.json"));

	// Generate environment variable mapping
	if (options.includeSecrets) {
		const envMapping = generateEnvMapping();
		fs.writeFileSync(
			path.join(outputDir, "env-mapping.md"),
			envMapping,
			"utf-8",
		);
		console.log(chalk.green("    ✓ Created env-mapping.md"));
	}

	// Generate migration checklist (try remote template first)
	const checklistResult = await loadMigrationTemplate(
		"heroku",
		"railway",
		"checklist",
		vars,
		() => generateChecklist(options),
	);
	logTemplateSource("MIGRATION_CHECKLIST.md", checklistResult.source);
	fs.writeFileSync(
		path.join(outputDir, "MIGRATION_CHECKLIST.md"),
		checklistResult.content,
		"utf-8",
	);
	console.log(chalk.green("    ✓ Created MIGRATION_CHECKLIST.md"));

	writeMigrationScripts(outputDir, {
		name: "Railway",
		programs: ["railway"],
		install: ["npm i -g @railway/cli"],
		create: "['init']",
		set: "['variables', 'set', pair]",
		status: "['status']",
		deploy: "['up']",
	});
}

function generateEnvMapping(): string {
	return `# Environment Variable Mapping: Heroku → Railway

## Common Variable Translations

| Heroku Variable | Railway Variable | Notes |
|-----------------|------------------|-------|
| \`DATABASE_URL\` | \`DATABASE_URL\` | Same format, Railway provides PostgreSQL |
| \`REDIS_URL\` | \`REDIS_URL\` | Same format |
| \`PORT\` | \`PORT\` | Railway sets this automatically |
| \`NODE_ENV\` | \`NODE_ENV\` | Set to \`production\` |
| \`HEROKU_APP_NAME\` | \`RAILWAY_SERVICE_NAME\` | Service name |

## Database Migration

If using Heroku Postgres:
1. Export data: \`heroku pg:backups:capture --app your-app\`
2. Download: \`heroku pg:backups:download --app your-app\`
3. Import to Railway PostgreSQL instance

## Steps to Set Environment Variables

\`\`\`bash
# List Heroku config vars
heroku config --app your-app

# Set Railway variables via CLI; the quotes keep $ and spaces as they are
railway variables set 'KEY=value'

# Or use Railway dashboard
# https://railway.app/project/[project-id]/settings
\`\`\`
`;
}

function generateChecklist(options: MigrationOptions): string {
	return `# Migration Checklist: Heroku → Railway

## Pre-Migration

- [ ] Export Heroku environment variables: \`heroku config --shell --app your-app > .env.heroku\`
- [ ] Backup database if applicable
- [ ] Document current Heroku add-ons
- [ ] Note current dyno configuration

## Automated Migration Script

Run the cross-platform migration script:
\`\`\`bash
# Set your app name
export HEROKU_APP_NAME=your-app   # Mac/Linux
set HEROKU_APP_NAME=your-app      # Windows CMD
$env:HEROKU_APP_NAME="your-app"   # Windows PowerShell

# Run migration
node migrate.js
\`\`\`

## Railway Setup (Manual)

- [ ] Create Railway account at https://railway.app
- [ ] Install Railway CLI: \`npm install -g @railway/cli\`
- [ ] Login: \`railway login\`
- [ ] Create new project: \`railway init\`

## Configuration

- [ ] Copy \`railway.json\` to your project root
- [ ] Set environment variables in Railway dashboard
- [ ] Configure custom domain (if needed)

## Database Migration

- [ ] Provision PostgreSQL on Railway
- [ ] Export Heroku database
- [ ] Import to Railway PostgreSQL
- [ ] Update \`DATABASE_URL\`

## Deployment

- [ ] Deploy: \`railway up\`
- [ ] Verify deployment in Railway dashboard
- [ ] Test application endpoints
- [ ] Monitor logs: \`railway logs\`

## DNS & Domain

- [ ] Add custom domain in Railway
- [ ] Update DNS records
- [ ] Verify SSL certificate

## Post-Migration

- [ ] Monitor for 24-48 hours
- [ ] Disable Heroku app
- [ ] Delete Heroku resources after verification

## Rollback Plan

If issues occur:
1. Re-enable Heroku app
2. Point DNS back to Heroku
3. Investigate and fix Railway deployment
`;
}
