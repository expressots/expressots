/** The command could not run: exit status 2. A finding is not an error. */
export class UpgradeError extends Error {
	constructor(
		message: string,
		readonly fix: string,
	) {
		super(message);
		this.name = "UpgradeError";
	}
}
