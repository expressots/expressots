"use strict";
// src/semconv.ts
/**
* The network IO operation direction.
*
* @example transmit
*
* @experimental This attribute is experimental and is subject to breaking changes in minor releases of `@opentelemetry/semantic-conventions`.
*/
const ATTR_NETWORK_IO_DIRECTION = "network.io.direction";
/**
* The logical CPU number [0..n-1].
*
* @example 1
*
* @experimental This attribute is experimental and is subject to breaking changes in minor releases of `@opentelemetry/semantic-conventions`.
*/
const ATTR_CPU_LOGICAL_NUMBER = "cpu.logical_number";
/**
* The mode of the CPU.
*
* @example idle
* @example interrupt
*
* @experimental This attribute is experimental and is subject to breaking changes in minor releases of `@opentelemetry/semantic-conventions`.
*/
const ATTR_CPU_MODE = "cpu.mode";
/**
* The device identifier
*
* @example (identifier)
*
* @experimental This attribute is experimental and is subject to breaking changes in minor releases of `@opentelemetry/semantic-conventions`.
*/
const ATTR_SYSTEM_DEVICE = "system.device";
/**
* The memory state
*
* @example free
* @example cached
*
* @experimental This attribute is experimental and is subject to breaking changes in minor releases of `@opentelemetry/semantic-conventions`.
*/
const ATTR_SYSTEM_MEMORY_STATE = "system.memory.state";
/**
* Total CPU seconds broken down by different states.
*
* @experimental This metric is experimental and is subject to breaking changes in minor releases of `@opentelemetry/semantic-conventions`.
*/
const METRIC_PROCESS_CPU_TIME = "process.cpu.time";
/**
* Difference in process.cpu.time since the last measurement, divided by the elapsed time and number of CPUs available to the process.
*
* @experimental This metric is experimental and is subject to breaking changes in minor releases of `@opentelemetry/semantic-conventions`.
*/
const METRIC_PROCESS_CPU_UTILIZATION = "process.cpu.utilization";
/**
* The amount of physical memory in use.
*
* @experimental This metric is experimental and is subject to breaking changes in minor releases of `@opentelemetry/semantic-conventions`.
*/
const METRIC_PROCESS_MEMORY_USAGE = "process.memory.usage";
/**
* Seconds each logical CPU spent on each mode.
*
* @experimental This metric is experimental and is subject to breaking changes in minor releases of `@opentelemetry/semantic-conventions`.
*/
const METRIC_SYSTEM_CPU_TIME = "system.cpu.time";
/**
* For each logical CPU, the utilization is calculated as the change in cumulative CPU time (cpu.time) over a measurement interval, divided by the elapsed time.
*
* @experimental This metric is experimental and is subject to breaking changes in minor releases of `@opentelemetry/semantic-conventions`.
*/
const METRIC_SYSTEM_CPU_UTILIZATION = "system.cpu.utilization";
/**
* Reports memory in use by state.
*
* @experimental This metric is experimental and is subject to breaking changes in minor releases of `@opentelemetry/semantic-conventions`.
*/
const METRIC_SYSTEM_MEMORY_USAGE = "system.memory.usage";
/**
* TODO.
*
* @experimental This metric is experimental and is subject to breaking changes in minor releases of `@opentelemetry/semantic-conventions`.
*/
const METRIC_SYSTEM_MEMORY_UTILIZATION = "system.memory.utilization";
/**
* Count of network errors detected.
*
* @note Measured as:
*
*   - Linux: the `errs` column in `/proc/net/dev` ([source](https://web.archive.org/web/20180321091318/http://www.onlamp.com/pub/a/linux/2000/11/16/LinuxAdmin.html)).
*   - Windows: [`InErrors`/`OutErrors`](https://docs.microsoft.com/windows/win32/api/netioapi/ns-netioapi-mib_if_row2)
*     from [`GetIfEntry2`](https://docs.microsoft.com/windows/win32/api/netioapi/nf-netioapi-getifentry2).
*
* @experimental This metric is experimental and is subject to breaking changes in minor releases of `@opentelemetry/semantic-conventions`.
*/
const METRIC_SYSTEM_NETWORK_ERRORS = "system.network.errors";
/**
* TODO.
*
* @experimental This metric is experimental and is subject to breaking changes in minor releases of `@opentelemetry/semantic-conventions`.
*/
const METRIC_SYSTEM_NETWORK_IO = "system.network.io";
/**
* The number of packets dropped.
*
* @experimental This metric is experimental and is subject to breaking changes in minor releases of `@opentelemetry/semantic-conventions`.
*/
const METRIC_SYSTEM_NETWORK_PACKET_DROPPED = "system.network.packet.dropped";
/**
* Enum value "receive" for attribute {@link ATTR_NETWORK_IO_DIRECTION}.
*
* @experimental This enum value is experimental and is subject to breaking changes in minor releases of `@opentelemetry/semantic-conventions`.
*/
const NETWORK_IO_DIRECTION_VALUE_RECEIVE = "receive";
/**
* Enum value "transmit" for attribute {@link ATTR_NETWORK_IO_DIRECTION}.
*
* @experimental This enum value is experimental and is subject to breaking changes in minor releases of `@opentelemetry/semantic-conventions`.
*/
const NETWORK_IO_DIRECTION_VALUE_TRANSMIT = "transmit";
/**
* Enum value "idle" for attribute {@link ATTR_CPU_MODE}.
*
* @experimental This enum value is experimental and is subject to breaking changes in minor releases of `@opentelemetry/semantic-conventions`.
*/
const CPU_MODE_VALUE_IDLE = "idle";
/**
* Enum value "interrupt" for attribute {@link ATTR_CPU_MODE}.
*
* @experimental This enum value is experimental and is subject to breaking changes in minor releases of `@opentelemetry/semantic-conventions`.
*/
const CPU_MODE_VALUE_INTERRUPT = "interrupt";
/**
* Enum value "nice" for attribute {@link ATTR_CPU_MODE}.
*
* @experimental This enum value is experimental and is subject to breaking changes in minor releases of `@opentelemetry/semantic-conventions`.
*/
const CPU_MODE_VALUE_NICE = "nice";
/**
* Enum value "system" for attribute {@link ATTR_CPU_MODE}.
*
* @experimental This enum value is experimental and is subject to breaking changes in minor releases of `@opentelemetry/semantic-conventions`.
*/
const CPU_MODE_VALUE_SYSTEM = "system";
/**
* Enum value "user" for attribute {@link ATTR_CPU_MODE}.
*
* @experimental This enum value is experimental and is subject to breaking changes in minor releases of `@opentelemetry/semantic-conventions`.
*/
const CPU_MODE_VALUE_USER = "user";
/**
* Enum value "free" for attribute {@link ATTR_SYSTEM_MEMORY_STATE}.
*
* @experimental This enum value is experimental and is subject to breaking changes in minor releases of `@opentelemetry/semantic-conventions`.
*/
const SYSTEM_MEMORY_STATE_VALUE_FREE = "free";
/**
* Enum value "used" for attribute {@link ATTR_SYSTEM_MEMORY_STATE}.
*
* Actual used virtual memory in bytes.
*
* @experimental This enum value is experimental and is subject to breaking changes in minor releases of `@opentelemetry/semantic-conventions`.
*/
const SYSTEM_MEMORY_STATE_VALUE_USED = "used";
exports.ATTR_CPU_LOGICAL_NUMBER = ATTR_CPU_LOGICAL_NUMBER;
exports.ATTR_CPU_MODE = ATTR_CPU_MODE;
exports.ATTR_NETWORK_IO_DIRECTION = ATTR_NETWORK_IO_DIRECTION;
exports.ATTR_SYSTEM_DEVICE = ATTR_SYSTEM_DEVICE;
exports.ATTR_SYSTEM_MEMORY_STATE = ATTR_SYSTEM_MEMORY_STATE;
exports.CPU_MODE_VALUE_IDLE = CPU_MODE_VALUE_IDLE;
exports.CPU_MODE_VALUE_INTERRUPT = CPU_MODE_VALUE_INTERRUPT;
exports.CPU_MODE_VALUE_NICE = CPU_MODE_VALUE_NICE;
exports.CPU_MODE_VALUE_SYSTEM = CPU_MODE_VALUE_SYSTEM;
exports.CPU_MODE_VALUE_USER = CPU_MODE_VALUE_USER;
exports.METRIC_PROCESS_CPU_TIME = METRIC_PROCESS_CPU_TIME;
exports.METRIC_PROCESS_CPU_UTILIZATION = METRIC_PROCESS_CPU_UTILIZATION;
exports.METRIC_PROCESS_MEMORY_USAGE = METRIC_PROCESS_MEMORY_USAGE;
exports.METRIC_SYSTEM_CPU_TIME = METRIC_SYSTEM_CPU_TIME;
exports.METRIC_SYSTEM_CPU_UTILIZATION = METRIC_SYSTEM_CPU_UTILIZATION;
exports.METRIC_SYSTEM_MEMORY_USAGE = METRIC_SYSTEM_MEMORY_USAGE;
exports.METRIC_SYSTEM_MEMORY_UTILIZATION = METRIC_SYSTEM_MEMORY_UTILIZATION;
exports.METRIC_SYSTEM_NETWORK_ERRORS = METRIC_SYSTEM_NETWORK_ERRORS;
exports.METRIC_SYSTEM_NETWORK_IO = METRIC_SYSTEM_NETWORK_IO;
exports.METRIC_SYSTEM_NETWORK_PACKET_DROPPED = METRIC_SYSTEM_NETWORK_PACKET_DROPPED;
exports.NETWORK_IO_DIRECTION_VALUE_RECEIVE = NETWORK_IO_DIRECTION_VALUE_RECEIVE;
exports.NETWORK_IO_DIRECTION_VALUE_TRANSMIT = NETWORK_IO_DIRECTION_VALUE_TRANSMIT;
exports.SYSTEM_MEMORY_STATE_VALUE_FREE = SYSTEM_MEMORY_STATE_VALUE_FREE;
exports.SYSTEM_MEMORY_STATE_VALUE_USED = SYSTEM_MEMORY_STATE_VALUE_USED;

//# sourceMappingURL=semconv.cjs.map