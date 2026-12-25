"use strict";
// src/utils.ts
const isPromise = (value) => {
	return typeof value?.then === "function";
};
const normalizeConfig = (config) => {
	config = Object.assign({}, config);
	if (!Array.isArray(config.emitIgnoreEventList)) config.emitIgnoreEventList = [];
	if (!Array.isArray(config.onIgnoreEventList)) config.onIgnoreEventList = [];
	return config;
};
const extractRoomsAttributeValue = (self) => {
	let rooms = self.rooms || self._rooms || self.sockets?._rooms || self.sockets?.rooms || [];
	if (!Array.isArray(rooms)) rooms = Array.from(rooms);
	if (rooms.length === 0 && self.id) rooms.push(self.id);
	return rooms;
};
exports.extractRoomsAttributeValue = extractRoomsAttributeValue;
exports.isPromise = isPromise;
exports.normalizeConfig = normalizeConfig;

//# sourceMappingURL=utils.cjs.map