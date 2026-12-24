"use strict";
let systeminformation_lib_network_js = require("systeminformation/lib/network.js");
// src/stats/si.ts
function getNetworkData() {
	return new Promise((resolve) => {
		(0, systeminformation_lib_network_js.networkStats)().then(resolve).catch(() => {
			resolve([]);
		});
	});
}
exports.getNetworkData = getNetworkData;

//# sourceMappingURL=si.cjs.map