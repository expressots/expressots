/**
 * Loaded by `running.ts` into the application it starts, before `main.js`:
 * tells the test which port the application's HTTP server has got.
 */

const { Server } = require("node:http");

const { listen } = Server.prototype;

// Only HTTP servers: v4 also opens the port for a moment with one of `node:net`,
// to see whether it is free.
Server.prototype.listen = function (...args) {
	this.once("listening", () => process.send(this.address().port));
	return listen.apply(this, args);
};
