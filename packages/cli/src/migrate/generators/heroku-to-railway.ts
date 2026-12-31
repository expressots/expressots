import type { MigrationOptions } from "../form";
import type { WrittenFile } from "../../utils/write-file";
import { npmTool } from "../../cicd/npm-tools";
import { findHealthCheck } from "../../containerize/analyzers/health-check";
import { writeMigrationFiles } from "./write-files";
import { getPlatformCommands, printCommands } from "./commands";
import { migrationScripts } from "./heroku-script";

/**
 * `railway init` creates a project without a service, and a variable needs
 * one. Each `init` creates another project, so a second run of the script goes
 * on with the project of the first.
 */
const CREATE_SERVICE = String.raw`// This lists variables, so it is not shown. It fails unless the project linked
    // to this folder has the service.
    if (run(cli, ['variables', '--service', HEROKU_APP], { stdio: 'ignore' }).failure) {
        const notCreated = show(cli, ['init']);
        if (notCreated) {
            console.error('  Error: ' + notCreated);
            console.error('Nothing was set or deployed. Sign in with "railway login", then run this script again.');
            process.exit(1);
        }

        // With a terminal as its output, it would ask for variables.
        const add = ['add', '--service', HEROKU_APP];
        const notAdded = show(cli, add, ['ignore', 'ignore', 'inherit']);
        if (notAdded) {
            console.error('  Error: ' + notAdded);
            console.error('The project has no service, so nothing was set or deployed. To finish by hand:');
            console.error('  1. Create the service, and press Esc when asked for a variable: ' + byHand(cli, ...add));
            console.error('  2. Run this script again in this folder. It goes on with the same project.');
            process.exit(1);
        }
    } else {
        console.log('  The linked project has the service ' + HEROKU_APP + ' already: going on with it.');
    }`;

export async function generateHerokuToRailway(
	outputDir: string,
	options: MigrationOptions,
): Promise<Array<WrittenFile>> {
	const health = findHealthCheck();
	const commands = getPlatformCommands({ fromHeroku: true });
	const railwayConfig = {
		$schema: "https://railway.app/railway.schema.json",
		build: {
			builder: "NIXPACKS",
		},
		deploy: {
			startCommand: commands.start,
			// Without a path, Railway asks nothing of the application.
			...(health.path && {
				healthcheckPath: health.path,
				healthcheckTimeout: 300,
			}),
			restartPolicyType: "ON_FAILURE",
			restartPolicyMaxRetries: 10,
		},
	};

	const written = await writeMigrationFiles(
		outputDir,
		options,
		{
			"railway.json": () => JSON.stringify(railwayConfig, null, 2),
			...(options.includeSecrets && {
				"env-mapping.md": generateEnvMapping,
			}),
			"MIGRATION_CHECKLIST.md": generateChecklist,
			...migrationScripts({
				name: "Railway",
				programs: ["railway"],
				install: [`npm i -g ${npmTool("@railway/cli")}`],
				create: CREATE_SERVICE,
				// The folder may be linked to another service of the project.
				set: "['variables', 'set', pair, '--service', HEROKU_APP]",
				status: "['status']",
				deploy: "['up', '--service', HEROKU_APP]",
			}),
		},
		health,
	);
	printCommands(written, "railway.json", commands);
	return written;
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
railway variables set 'KEY=value' --service your-app

# Or use Railway dashboard
# https://railway.app/project/[project-id]/settings
\`\`\`
`;
}

function generateChecklist(): string {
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
- [ ] Install Railway CLI: \`npm install -g ${npmTool("@railway/cli")}\`
- [ ] Login: \`railway login\`
- [ ] Create new project: \`railway init\`
- [ ] Create its service, which the variables belong to: \`railway add --service your-app\`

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

- [ ] Deploy: \`railway up --service your-app\`
- [ ] Verify deployment in Railway dashboard
- [ ] Test application endpoints
- [ ] Monitor logs: \`railway logs --service your-app\`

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
