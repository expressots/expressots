import { ATTR_SERVER_ADDRESS, ATTR_SERVER_PORT } from "@opentelemetry/semantic-conventions";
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
			attrs[ATTR_SERVER_ADDRESS] = host;
			if (!isNaN(portNumber)) attrs[ATTR_SERVER_PORT] = portNumber;
			return attrs;
		}
		if (host) {
			const attrs = {};
			attrs[ATTR_SERVER_ADDRESS] = host;
			return attrs;
		}
	}
	return {};
};
export { getPeerAttributes };

//# sourceMappingURL=utils.mjs.map