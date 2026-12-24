"use strict";
const require_version = require("./version.cjs");
const require_semconv = require("./semconv.cjs");
const require_common = require("./stats/common.cjs");
const require_si = require("./stats/si.cjs");
let _opentelemetry_instrumentation = require("@opentelemetry/instrumentation");
// src/metric.ts
/** @knipignore */
var HostMetricsInstrumentation = class extends _opentelemetry_instrumentation.InstrumentationBase {
	_batchCallback;
	_observables = [];
	constructor(config = {}) {
		super(require_version.PACKAGE_NAME, require_version.PACKAGE_VERSION, config);
	}
	init() {}
	_updateMetricInstruments() {
		this._doUnregister();
		if (this.isEnabled()) this._doRegister();
	}
	enable() {
		super.enable();
		if (!this._batchCallback) this._doRegister();
	}
	disable() {
		super.disable();
		this._doUnregister();
	}
	_doUnregister() {
		if (this._batchCallback && this._observables.length > 0) this.meter.removeBatchObservableCallback(this._batchCallback, this._observables);
		this._observables = [];
		this._batchCallback = void 0;
	}
	_doRegister() {
		const metricGroups = this._config.metricGroups;
		const systemCpuGroupEnabled = !metricGroups || metricGroups.includes("system.cpu");
		const systemMemoryGroupEnabled = !metricGroups || metricGroups.includes("system.memory");
		const systemNetworkGroupEnabled = !metricGroups || metricGroups.includes("system.network");
		const processCpuGroupEnabled = !metricGroups || metricGroups.includes("process.cpu");
		const processMemoryGroupEnabled = !metricGroups || metricGroups.includes("process.memory");
		const observables = [];
		let cpuTime;
		let cpuUtilization;
		let memoryUsage;
		let memoryUtilization;
		let processCpuTime;
		let processCpuUtilization;
		let processMemoryUsage;
		let networkDropped;
		let networkErrors;
		let networkIo;
		if (systemCpuGroupEnabled) {
			cpuTime = this.meter.createObservableCounter(require_semconv.METRIC_SYSTEM_CPU_TIME, {
				description: "Cpu time in seconds",
				unit: "s"
			});
			observables.push(cpuTime);
			cpuUtilization = this.meter.createObservableGauge(require_semconv.METRIC_SYSTEM_CPU_UTILIZATION, { description: "Cpu usage time 0-1" });
			observables.push(cpuUtilization);
		}
		if (systemMemoryGroupEnabled) {
			memoryUsage = this.meter.createObservableGauge(require_semconv.METRIC_SYSTEM_MEMORY_USAGE, { description: "Memory usage in bytes" });
			observables.push(memoryUsage);
			memoryUtilization = this.meter.createObservableGauge(require_semconv.METRIC_SYSTEM_MEMORY_UTILIZATION, { description: "Memory usage 0-1" });
			observables.push(memoryUtilization);
		}
		if (systemNetworkGroupEnabled) {
			networkDropped = this.meter.createObservableCounter(require_semconv.METRIC_SYSTEM_NETWORK_PACKET_DROPPED, { description: "Network dropped packets" });
			observables.push(networkDropped);
			networkErrors = this.meter.createObservableCounter(require_semconv.METRIC_SYSTEM_NETWORK_ERRORS, { description: "Network errors counter" });
			observables.push(networkErrors);
			networkIo = this.meter.createObservableCounter(require_semconv.METRIC_SYSTEM_NETWORK_IO, { description: "Network transmit and received bytes" });
			observables.push(networkIo);
		}
		if (processCpuGroupEnabled) {
			processCpuTime = this.meter.createObservableCounter(require_semconv.METRIC_PROCESS_CPU_TIME, {
				description: "Process Cpu time in seconds",
				unit: "s"
			});
			observables.push(processCpuTime);
			processCpuUtilization = this.meter.createObservableGauge(require_semconv.METRIC_PROCESS_CPU_UTILIZATION, { description: "Process Cpu usage time 0-1" });
			observables.push(processCpuUtilization);
		}
		if (processMemoryGroupEnabled) {
			processMemoryUsage = this.meter.createObservableGauge(require_semconv.METRIC_PROCESS_MEMORY_USAGE, { description: "Process Memory usage in bytes" });
			observables.push(processMemoryUsage);
		}
		this._batchCallback = async (observableResult) => {
			if (systemCpuGroupEnabled) {
				const cpuUsages = require_common.getCpuUsageData();
				this._batchUpdateCpuUsages(observableResult, cpuUsages, cpuTime, cpuUtilization);
			}
			if (systemMemoryGroupEnabled) {
				const memoryData = require_common.getMemoryData();
				this._batchUpdateMemUsages(observableResult, memoryData, memoryUsage, memoryUtilization);
			}
			if (processCpuGroupEnabled) {
				const processCpuUsage = require_common.getProcessCpuUsageData();
				this._batchUpdateProcessCpuUsages(observableResult, processCpuUsage, processCpuTime, processCpuUtilization);
			}
			if (processMemoryGroupEnabled) {
				const processMemory = require_common.getProcessMemoryData();
				this._batchUpdateProcessMemUsage(observableResult, processMemory, processMemoryUsage);
			}
			if (systemNetworkGroupEnabled) {
				const networkData = await require_si.getNetworkData();
				this._batchUpdateNetworkData(observableResult, networkData, networkDropped, networkErrors, networkIo);
			}
		};
		this.meter.addBatchObservableCallback(this._batchCallback, observables);
		this._observables = observables;
	}
	_batchUpdateCpuUsages(observableResult, cpuUsages, cpuTime, cpuUtilization) {
		for (let i = 0, j = cpuUsages.length; i < j; i++) {
			const cpuUsage = cpuUsages[i];
			observableResult.observe(cpuTime, cpuUsage.user, {
				[require_semconv.ATTR_CPU_MODE]: require_semconv.CPU_MODE_VALUE_USER,
				[require_semconv.ATTR_CPU_LOGICAL_NUMBER]: cpuUsage.cpuNumber
			});
			observableResult.observe(cpuTime, cpuUsage.system, {
				[require_semconv.ATTR_CPU_MODE]: require_semconv.CPU_MODE_VALUE_SYSTEM,
				[require_semconv.ATTR_CPU_LOGICAL_NUMBER]: cpuUsage.cpuNumber
			});
			observableResult.observe(cpuTime, cpuUsage.idle, {
				[require_semconv.ATTR_CPU_MODE]: require_semconv.CPU_MODE_VALUE_IDLE,
				[require_semconv.ATTR_CPU_LOGICAL_NUMBER]: cpuUsage.cpuNumber
			});
			observableResult.observe(cpuTime, cpuUsage.interrupt, {
				[require_semconv.ATTR_CPU_MODE]: require_semconv.CPU_MODE_VALUE_INTERRUPT,
				[require_semconv.ATTR_CPU_LOGICAL_NUMBER]: cpuUsage.cpuNumber
			});
			observableResult.observe(cpuTime, cpuUsage.nice, {
				[require_semconv.ATTR_CPU_MODE]: require_semconv.CPU_MODE_VALUE_NICE,
				[require_semconv.ATTR_CPU_LOGICAL_NUMBER]: cpuUsage.cpuNumber
			});
			observableResult.observe(cpuUtilization, cpuUsage.userP, {
				[require_semconv.ATTR_CPU_MODE]: require_semconv.CPU_MODE_VALUE_USER,
				[require_semconv.ATTR_CPU_LOGICAL_NUMBER]: cpuUsage.cpuNumber
			});
			observableResult.observe(cpuUtilization, cpuUsage.systemP, {
				[require_semconv.ATTR_CPU_MODE]: require_semconv.CPU_MODE_VALUE_SYSTEM,
				[require_semconv.ATTR_CPU_LOGICAL_NUMBER]: cpuUsage.cpuNumber
			});
			observableResult.observe(cpuUtilization, cpuUsage.idleP, {
				[require_semconv.ATTR_CPU_MODE]: require_semconv.CPU_MODE_VALUE_IDLE,
				[require_semconv.ATTR_CPU_LOGICAL_NUMBER]: cpuUsage.cpuNumber
			});
			observableResult.observe(cpuUtilization, cpuUsage.interruptP, {
				[require_semconv.ATTR_CPU_MODE]: require_semconv.CPU_MODE_VALUE_INTERRUPT,
				[require_semconv.ATTR_CPU_LOGICAL_NUMBER]: cpuUsage.cpuNumber
			});
			observableResult.observe(cpuUtilization, cpuUsage.niceP, {
				[require_semconv.ATTR_CPU_MODE]: require_semconv.CPU_MODE_VALUE_NICE,
				[require_semconv.ATTR_CPU_LOGICAL_NUMBER]: cpuUsage.cpuNumber
			});
		}
	}
	_batchUpdateProcessCpuUsages(observableResult, processCpuUsage, processCpuTime, processCpuUtilization) {
		observableResult.observe(processCpuTime, processCpuUsage.user, { [require_semconv.ATTR_CPU_MODE]: require_semconv.CPU_MODE_VALUE_USER });
		observableResult.observe(processCpuTime, processCpuUsage.system, { [require_semconv.ATTR_CPU_MODE]: require_semconv.CPU_MODE_VALUE_SYSTEM });
		observableResult.observe(processCpuUtilization, processCpuUsage.userP, { [require_semconv.ATTR_CPU_MODE]: require_semconv.CPU_MODE_VALUE_USER });
		observableResult.observe(processCpuUtilization, processCpuUsage.systemP, { [require_semconv.ATTR_CPU_MODE]: require_semconv.CPU_MODE_VALUE_SYSTEM });
	}
	_batchUpdateMemUsages(observableResult, memUsage, memoryUsage, memoryUtilization) {
		observableResult.observe(memoryUsage, memUsage.used, { [require_semconv.ATTR_SYSTEM_MEMORY_STATE]: require_semconv.SYSTEM_MEMORY_STATE_VALUE_USED });
		observableResult.observe(memoryUsage, memUsage.free, { [require_semconv.ATTR_SYSTEM_MEMORY_STATE]: require_semconv.SYSTEM_MEMORY_STATE_VALUE_FREE });
		observableResult.observe(memoryUtilization, memUsage.usedP, { [require_semconv.ATTR_SYSTEM_MEMORY_STATE]: require_semconv.SYSTEM_MEMORY_STATE_VALUE_USED });
		observableResult.observe(memoryUtilization, memUsage.freeP, { [require_semconv.ATTR_SYSTEM_MEMORY_STATE]: require_semconv.SYSTEM_MEMORY_STATE_VALUE_FREE });
	}
	_batchUpdateProcessMemUsage(observableResult, memoryUsage, processMemoryUsage) {
		observableResult.observe(processMemoryUsage, memoryUsage);
	}
	_batchUpdateNetworkData(observableResult, networkUsages, networkDropped, networkErrors, networkIo) {
		for (let i = 0, j = networkUsages.length; i < j; i++) {
			const networkUsage = networkUsages[i];
			observableResult.observe(networkDropped, networkUsage.rx_dropped, {
				[require_semconv.ATTR_SYSTEM_DEVICE]: networkUsage.iface,
				[require_semconv.ATTR_NETWORK_IO_DIRECTION]: require_semconv.NETWORK_IO_DIRECTION_VALUE_RECEIVE
			});
			observableResult.observe(networkDropped, networkUsage.tx_dropped, {
				[require_semconv.ATTR_SYSTEM_DEVICE]: networkUsage.iface,
				[require_semconv.ATTR_NETWORK_IO_DIRECTION]: require_semconv.NETWORK_IO_DIRECTION_VALUE_TRANSMIT
			});
			observableResult.observe(networkErrors, networkUsage.rx_errors, {
				[require_semconv.ATTR_SYSTEM_DEVICE]: networkUsage.iface,
				[require_semconv.ATTR_NETWORK_IO_DIRECTION]: require_semconv.NETWORK_IO_DIRECTION_VALUE_RECEIVE
			});
			observableResult.observe(networkErrors, networkUsage.tx_errors, {
				[require_semconv.ATTR_SYSTEM_DEVICE]: networkUsage.iface,
				[require_semconv.ATTR_NETWORK_IO_DIRECTION]: require_semconv.NETWORK_IO_DIRECTION_VALUE_TRANSMIT
			});
			observableResult.observe(networkIo, networkUsage.rx_bytes, {
				[require_semconv.ATTR_SYSTEM_DEVICE]: networkUsage.iface,
				[require_semconv.ATTR_NETWORK_IO_DIRECTION]: require_semconv.NETWORK_IO_DIRECTION_VALUE_RECEIVE
			});
			observableResult.observe(networkIo, networkUsage.tx_bytes, {
				[require_semconv.ATTR_SYSTEM_DEVICE]: networkUsage.iface,
				[require_semconv.ATTR_NETWORK_IO_DIRECTION]: require_semconv.NETWORK_IO_DIRECTION_VALUE_TRANSMIT
			});
		}
	}
};
exports.HostMetricsInstrumentation = HostMetricsInstrumentation;

//# sourceMappingURL=metric.cjs.map