/**
 * The GitHub actions of others that the pipelines use, each at the commit of
 * a released version. A tag or a branch can be moved to other code, which
 * would then run with the secrets of the project; a commit cannot. GitHub's
 * own `actions/*` stay at a major version.
 *
 * To update one, look its tag up in the action's own repository, and take
 * the line that ends in `^{}` where there is one:
 *
 *     git ls-remote https://github.com/aquasecurity/trivy-action 'refs/tags/v0.36.0*'
 */
const ACTIONS: Record<string, { version: string; commit: string }> = {
	"aquasecurity/trivy-action": {
		version: "v0.36.0",
		commit: "ed142fd0673e97e23eac54620cfb913e5ce36c25",
	},
	"aws-actions/configure-aws-credentials": {
		version: "v4.3.1",
		commit: "7474bc4690e29a8392af63c5b98e7449536d5c3a",
	},
	"azure/setup-kubectl": {
		version: "v3.2",
		commit: "901a10e89ea615cf61f57ac05cecdf23e7de06d8",
	},
	"codecov/codecov-action": {
		version: "v4.6.0",
		commit: "b9fd7d16f6d7d1b5d2bec1a2887e65ceed900238",
	},
	"dependency-check/Dependency-Check_Action": {
		version: "1.1.0",
		commit: "75ba02d6183445fe0761d26e836bde58b1560600",
	},
	"docker/build-push-action": {
		version: "v5.4.0",
		commit: "ca052bb54ab0790a636c9b5f226502c73d547a25",
	},
	"docker/login-action": {
		version: "v3.7.0",
		commit: "c94ce9fb468520275223c153574b00df6fe4bcc9",
	},
	"docker/metadata-action": {
		version: "v5.10.0",
		commit: "c299e40c65443455700f0fdfc63efafe5b349051",
	},
	"docker/setup-buildx-action": {
		version: "v3.12.0",
		commit: "8d2750c68a42422c14e847fe6c8ac0403b4cbd6f",
	},
	"docker/setup-qemu-action": {
		version: "v3.7.0",
		commit: "c7c53464625b32c7a7e944ae62b3e17d2b600130",
	},
	"github/codeql-action": {
		version: "v3.39.7",
		commit: "107d1bed955603d0450c957e04541fd3660ec063",
	},
	"google-github-actions/auth": {
		version: "v2.1.13",
		commit: "c200f3691d83b41bf9bbd8638997a462592937ed",
	},
	"google-github-actions/deploy-cloudrun": {
		version: "v2.7.6",
		commit: "251330ba9a8a34bfbc1622895f42e1d53fd14522",
	},
	"oven-sh/setup-bun": {
		version: "v2.2.0",
		commit: "0c5077e51419868618aeaa5fe8019c62421857d6",
	},
	"pnpm/action-setup": {
		version: "v6.1.1",
		commit: "73e46992e05b19abd31f2f3c20e0e7370d762115",
	},
	"snyk/actions": {
		version: "v1.0.0",
		commit: "9adf32b1121593767fc3c057af55b55db032dc04",
	},
	"superfly/flyctl-actions": {
		version: "1.6",
		commit: "ed8efb33836e8b2096c7fd3ba1c8afe303ebbff1",
	},
};

/** What follows `uses:` for an action, or one in a folder of its repository. */
export function action(name: string): string {
	const { version, commit } = ACTIONS[name.split("/", 2).join("/")];
	return `${name}@${commit} # ${version}`;
}
