import { networkStats } from "systeminformation/lib/network.js";
// src/stats/si.ts
function getNetworkData() {
	return new Promise((resolve) => {
		networkStats().then(resolve).catch(() => {
			resolve([]);
		});
	});
}
export { getNetworkData };

//# sourceMappingURL=si.mjs.map