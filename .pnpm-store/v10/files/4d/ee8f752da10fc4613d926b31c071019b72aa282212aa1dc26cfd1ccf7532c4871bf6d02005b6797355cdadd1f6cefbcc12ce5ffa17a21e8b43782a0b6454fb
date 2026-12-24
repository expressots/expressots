"use strict";
let _opentelemetry_semantic_conventions = require("@opentelemetry/semantic-conventions");
// src/utils.ts
const getPeerAttributes = (client, server, query) => {
	if (!server) {
		if (client.servers.length === 1) server = client.servers[0];
		else {
			let redundancy = client.redundancy && client.redundancy < client.servers.length;
			const queryRedundancy = query.redundancyEnabled;
			if (redundancy && queryRedundancy) {
				redundancy = client.HashRing.range(query.key, client.redundancy + 1, true);
				server = redundancy.shift();
			} else server = client.HashRing.get(query.key);
		}
	}
	if (typeof server === "string") {
		const [host, port] = server && server.split(":");
		if (host && port) {
			const portNumber = parseInt(port, 10);
			const attrs = {};
			attrs[_opentelemetry_semantic_conventions.ATTR_SERVER_ADDRESS] = host;
			if (!isNaN(portNumber)) attrs[_opentelemetry_semantic_conventions.ATTR_SERVER_PORT] = portNumber;
			return attrs;
		}
		if (host) {
			const attrs = {};
			attrs[_opentelemetry_semantic_conventions.ATTR_SERVER_ADDRESS] = host;
			return attrs;
		}
	}
	return {};
};
exports.getPeerAttributes = getPeerAttributes;

//# sourceMappingURL=utils.cjs.map