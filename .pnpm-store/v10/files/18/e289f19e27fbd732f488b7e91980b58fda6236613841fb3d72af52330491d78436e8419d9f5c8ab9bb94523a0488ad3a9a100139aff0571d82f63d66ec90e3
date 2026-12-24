Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
const require_LoggerProvider = require("./LoggerProvider.cjs");
const require_ConsoleLogRecordExporter = require("./export/ConsoleLogRecordExporter.cjs");
const require_SimpleLogRecordProcessor = require("./export/SimpleLogRecordProcessor.cjs");
const require_InMemoryLogRecordExporter = require("./export/InMemoryLogRecordExporter.cjs");
let _platform = require("#platform");
const require_LoggerConfigurators = require("./config/LoggerConfigurators.cjs");
Object.defineProperty(exports, "BatchLogRecordProcessor", {
	enumerable: true,
	get: function() {
		return _platform.BatchLogRecordProcessor;
	}
});
exports.ConsoleLogRecordExporter = require_ConsoleLogRecordExporter.ConsoleLogRecordExporter;
exports.InMemoryLogRecordExporter = require_InMemoryLogRecordExporter.InMemoryLogRecordExporter;
exports.LoggerProvider = require_LoggerProvider.LoggerProvider;
exports.SimpleLogRecordProcessor = require_SimpleLogRecordProcessor.SimpleLogRecordProcessor;
exports.createLoggerConfigurator = require_LoggerConfigurators.createLoggerConfigurator;
