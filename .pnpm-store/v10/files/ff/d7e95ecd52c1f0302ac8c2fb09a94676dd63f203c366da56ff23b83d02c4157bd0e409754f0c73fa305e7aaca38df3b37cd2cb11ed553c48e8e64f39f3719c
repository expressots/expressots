import { PACKAGE_NAME, PACKAGE_VERSION } from "./version.mjs";
import { ATTR_CPU_LOGICAL_NUMBER, ATTR_CPU_MODE, ATTR_NETWORK_IO_DIRECTION, ATTR_SYSTEM_DEVICE, ATTR_SYSTEM_MEMORY_STATE, CPU_MODE_VALUE_IDLE, CPU_MODE_VALUE_INTERRUPT, CPU_MODE_VALUE_NICE, CPU_MODE_VALUE_SYSTEM, CPU_MODE_VALUE_USER, METRIC_PROCESS_CPU_TIME, METRIC_PROCESS_CPU_UTILIZATION, METRIC_PROCESS_MEMORY_USAGE, METRIC_SYSTEM_CPU_TIME, METRIC_SYSTEM_CPU_UTILIZATION, METRIC_SYSTEM_MEMORY_USAGE, METRIC_SYSTEM_MEMORY_UTILIZATION, METRIC_SYSTEM_NETWORK_ERRORS, METRIC_SYSTEM_NETWORK_IO, METRIC_SYSTEM_NETWORK_PACKET_DROPPED, NETWORK_IO_DIRECTION_VALUE_RECEIVE, NETWORK_IO_DIRECTION_VALUE_TRANSMIT, SYSTEM_MEMORY_STATE_VALUE_FREE, SYSTEM_MEMORY_STATE_VALUE_USED } from "./semconv.mjs";
import { getCpuUsageData, getMemoryData, getProcessCpuUsageData, getProcessMemoryData } from "./stats/common.mjs";
import { getNetworkData } from "./stats/si.mjs";
import { InstrumentationBase } from "@opentelemetry/instrumentation";
// src/metric.ts
/** @knipignore */
var HostMetricsInstrumentation = class extends InstrumentationBase {
	_batchCallback;
	_observables = [];
	constructor(config = {}) {
		super(PACKAGE_NAME, PACKAGE_VERSION, config);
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
			cpuTime = this.meter.createObservableCounter(METRIC_SYSTEM_CPU_TIME, {
				description: "Cpu time in seconds",
				unit: "s"
			});
			observables.push(cpuTime);
			cpuUtilization = this.meter.createObservableGauge(METRIC_SYSTEM_CPU_UTILIZATION, { description: "Cpu usage time 0-1" });
			observables.push(cpuUtilization);
		}
		if (systemMemoryGroupEnabled) {
			memoryUsage = this.meter.createObservableGauge(METRIC_SYSTEM_MEMORY_USAGE, { description: "Memory usage in bytes" });
			observables.push(memoryUsage);
			memoryUtilization = this.meter.createObservableGauge(METRIC_SYSTEM_MEMORY_UTILIZATION, { description: "Memory usage 0-1" });
			observables.push(memoryUtilization);
		}
		if (systemNetworkGroupEnabled) {
			networkDropped = this.meter.createObservableCounter(METRIC_SYSTEM_NETWORK_PACKET_DROPPED, { description: "Network dropped packets" });
			observables.push(networkDropped);
			networkErrors = this.meter.createObservableCounter(METRIC_SYSTEM_NETWORK_ERRORS, { description: "Network errors counter" });
			observables.push(networkErrors);
			networkIo = this.meter.createObservableCounter(METRIC_SYSTEM_NETWORK_IO, { description: "Network transmit and received bytes" });
			observables.push(networkIo);
		}
		if (processCpuGroupEnabled) {
			processCpuTime = this.meter.createObservableCounter(METRIC_PROCESS_CPU_TIME, {
				description: "Process Cpu time in seconds",
				unit: "s"
			});
			observables.push(processCpuTime);
			processCpuUtilization = this.meter.createObservableGauge(METRIC_PROCESS_CPU_UTILIZATION, { description: "Process Cpu usage time 0-1" });
			observables.push(processCpuUtilization);
		}
		if (processMemoryGroupEnabled) {
			processMemoryUsage = this.meter.createObservableGauge(METRIC_PROCESS_MEMORY_USAGE, { description: "Process Memory usage in bytes" });
			observables.push(processMemoryUsage);
		}
		this._batchCallback = async (observableResult) => {
			if (systemCpuGroupEnabled) {
				const cpuUsages = getCpuUsageData();
				this._batchUpdateCpuUsages(observableResult, cpuUsages, cpuTime, cpuUtilization);
			}
			if (systemMemoryGroupEnabled) {
				const memoryData = getMemoryData();
				this._batchUpdateMemUsages(observableResult, memoryData, memoryUsage, memoryUtilization);
			}
			if (processCpuGroupEnabled) {
				const processCpuUsage = getProcessCpuUsageData();
				this._batchUpdateProcessCpuUsages(observableResult, processCpuUsage, processCpuTime, processCpuUtilization);
			}
			if (processMemoryGroupEnabled) {
				const processMemory = getProcessMemoryData();
				this._batchUpdateProcessMemUsage(observableResult, processMemory, processMemoryUsage);
			}
			if (systemNetworkGroupEnabled) {
				const networkData = await getNetworkData();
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
				[ATTR_CPU_MODE]: CPU_MODE_VALUE_USER,
				[ATTR_CPU_LOGICAL_NUMBER]: cpuUsage.cpuNumber
			});
			observableResult.observe(cpuTime, cpuUsage.system, {
				[ATTR_CPU_MODE]: CPU_MODE_VALUE_SYSTEM,
				[ATTR_CPU_LOGICAL_NUMBER]: cpuUsage.cpuNumber
			});
			observableResult.observe(cpuTime, cpuUsage.idle, {
				[ATTR_CPU_MODE]: CPU_MODE_VALUE_IDLE,
				[ATTR_CPU_LOGICAL_NUMBER]: cpuUsage.cpuNumber
			});
			observableResult.observe(cpuTime, cpuUsage.interrupt, {
				[ATTR_CPU_MODE]: CPU_MODE_VALUE_INTERRUPT,
				[ATTR_CPU_LOGICAL_NUMBER]: cpuUsage.cpuNumber
			});
			observableResult.observe(cpuTime, cpuUsage.nice, {
				[ATTR_CPU_MODE]: CPU_MODE_VALUE_NICE,
				[ATTR_CPU_LOGICAL_NUMBER]: cpuUsage.cpuNumber
			});
			observableResult.observe(cpuUtilization, cpuUsage.userP, {
				[ATTR_CPU_MODE]: CPU_MODE_VALUE_USER,
				[ATTR_CPU_LOGICAL_NUMBER]: cpuUsage.cpuNumber
			});
			observableResult.observe(cpuUtilization, cpuUsage.systemP, {
				[ATTR_CPU_MODE]: CPU_MODE_VALUE_SYSTEM,
				[ATTR_CPU_LOGICAL_NUMBER]: cpuUsage.cpuNumber
			});
			observableResult.observe(cpuUtilization, cpuUsage.idleP, {
				[ATTR_CPU_MODE]: CPU_MODE_VALUE_IDLE,
				[ATTR_CPU_LOGICAL_NUMBER]: cpuUsage.cpuNumber
			});
			observableResult.observe(cpuUtilization, cpuUsage.interruptP, {
				[ATTR_CPU_MODE]: CPU_MODE_VALUE_INTERRUPT,
				[ATTR_CPU_LOGICAL_NUMBER]: cpuUsage.cpuNumber
			});
			observableResult.observe(cpuUtilization, cpuUsage.niceP, {
				[ATTR_CPU_MODE]: CPU_MODE_VALUE_NICE,
				[ATTR_CPU_LOGICAL_NUMBER]: cpuUsage.cpuNumber
			});
		}
	}
	_batchUpdateProcessCpuUsages(observableResult, processCpuUsage, processCpuTime, processCpuUtilization) {
		observableResult.observe(processCpuTime, processCpuUsage.user, { [ATTR_CPU_MODE]: CPU_MODE_VALUE_USER });
		observableResult.observe(processCpuTime, processCpuUsage.system, { [ATTR_CPU_MODE]: CPU_MODE_VALUE_SYSTEM });
		observableResult.observe(processCpuUtilization, processCpuUsage.userP, { [ATTR_CPU_MODE]: CPU_MODE_VALUE_USER });
		observableResult.observe(processCpuUtilization, processCpuUsage.systemP, { [ATTR_CPU_MODE]: CPU_MODE_VALUE_SYSTEM });
	}
	_batchUpdateMemUsages(observableResult, memUsage, memoryUsage, memoryUtilization) {
		observableResult.observe(memoryUsage, memUsage.used, { [ATTR_SYSTEM_MEMORY_STATE]: SYSTEM_MEMORY_STATE_VALUE_USED });
		observableResult.observe(memoryUsage, memUsage.free, { [ATTR_SYSTEM_MEMORY_STATE]: SYSTEM_MEMORY_STATE_VALUE_FREE });
		observableResult.observe(memoryUtilization, memUsage.usedP, { [ATTR_SYSTEM_MEMORY_STATE]: SYSTEM_MEMORY_STATE_VALUE_USED });
		observableResult.observe(memoryUtilization, memUsage.freeP, { [ATTR_SYSTEM_MEMORY_STATE]: SYSTEM_MEMORY_STATE_VALUE_FREE });
	}
	_batchUpdateProcessMemUsage(observableResult, memoryUsage, processMemoryUsage) {
		observableResult.observe(processMemoryUsage, memoryUsage);
	}
	_batchUpdateNetworkData(observableResult, networkUsages, networkDropped, networkErrors, networkIo) {
		for (let i = 0, j = networkUsages.length; i < j; i++) {
			const networkUsage = networkUsages[i];
			observableResult.observe(networkDropped, networkUsage.rx_dropped, {
				[ATTR_SYSTEM_DEVICE]: networkUsage.iface,
				[ATTR_NETWORK_IO_DIRECTION]: NETWORK_IO_DIRECTION_VALUE_RECEIVE
			});
			observableResult.observe(networkDropped, networkUsage.tx_dropped, {
				[ATTR_SYSTEM_DEVICE]: networkUsage.iface,
				[ATTR_NETWORK_IO_DIRECTION]: NETWORK_IO_DIRECTION_VALUE_TRANSMIT
			});
			observableResult.observe(networkErrors, networkUsage.rx_errors, {
				[ATTR_SYSTEM_DEVICE]: networkUsage.iface,
				[ATTR_NETWORK_IO_DIRECTION]: NETWORK_IO_DIRECTION_VALUE_RECEIVE
			});
			observableResult.observe(networkErrors, networkUsage.tx_errors, {
				[ATTR_SYSTEM_DEVICE]: networkUsage.iface,
				[ATTR_NETWORK_IO_DIRECTION]: NETWORK_IO_DIRECTION_VALUE_TRANSMIT
			});
			observableResult.observe(networkIo, networkUsage.rx_bytes, {
				[ATTR_SYSTEM_DEVICE]: networkUsage.iface,
				[ATTR_NETWORK_IO_DIRECTION]: NETWORK_IO_DIRECTION_VALUE_RECEIVE
			});
			observableResult.observe(networkIo, networkUsage.tx_bytes, {
				[ATTR_SYSTEM_DEVICE]: networkUsage.iface,
				[ATTR_NETWORK_IO_DIRECTION]: NETWORK_IO_DIRECTION_VALUE_TRANSMIT
			});
		}
	}
};
export { HostMetricsInstrumentation };

//# sourceMappingURL=metric.mjs.map