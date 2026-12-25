"use strict";
let os = require("os");
// src/stats/common.ts
const MILLISECOND = 1 / 1e3;
const MICROSECOND = 1 / 1e6;
/**
* We get data as soon as we load the module so the 1st collect
* of the metric already has valuable data to be sent.
*/
let prevOsData = {
	time: Date.now(),
	cpus: (0, os.cpus)()
};
/**
* For each CPU returned by `os.cpus()` it returns
* - the CPU times in each state (user, sys, ...) in seconds
* - the % of time the CPU was in each state since last measurement
*/
function getCpuUsageData() {
	const currentTime = Date.now();
	const timeElapsed = currentTime - prevOsData.time;
	const currentOsData = {
		time: currentTime,
		cpus: (0, os.cpus)()
	};
	const usageData = currentOsData.cpus.map((cpu, cpuNumber) => {
		const prevTimes = prevOsData.cpus[cpuNumber].times;
		const currTimes = cpu.times;
		const idle = currTimes.idle * MILLISECOND;
		const user = currTimes.user * MILLISECOND;
		const system = currTimes.sys * MILLISECOND;
		const interrupt = currTimes.irq * MILLISECOND;
		const nice = currTimes.nice * MILLISECOND;
		const idleP = (currTimes.idle - prevTimes.idle) / timeElapsed;
		const userP = (currTimes.user - prevTimes.user) / timeElapsed;
		const systemP = (currTimes.sys - prevTimes.sys) / timeElapsed;
		const interruptP = (currTimes.irq - prevTimes.irq) / timeElapsed;
		const niceP = (currTimes.nice - prevTimes.nice) / timeElapsed;
		return {
			cpuNumber: String(cpuNumber),
			idle,
			user,
			system,
			interrupt,
			nice,
			userP,
			systemP,
			idleP,
			interruptP,
			niceP
		};
	});
	prevOsData = currentOsData;
	return usageData;
}
/**
* We get data as soon as we load the module so the 1st collect
* of the metric already has valuable data to be sent.
*/
let prevProcData = {
	time: Date.now(),
	usage: process.cpuUsage()
};
/**
* Gets the process CPU usage and returns
* - the time spent in `user` state
* - the time spent in `system` state
* - the % of time in `user` state since last measurement
* - the % of time in `system` state since last measurement
*/
function getProcessCpuUsageData() {
	const currentTime = Date.now();
	const currentUsage = process.cpuUsage();
	const prevUsage = prevProcData.usage;
	const cpusTimeElapsed = (currentTime - prevProcData.time) * 1e3 * prevOsData.cpus.length;
	const user = currentUsage.user * MICROSECOND;
	const system = currentUsage.system * MICROSECOND;
	const userP = (currentUsage.user - prevUsage.user) / cpusTimeElapsed;
	const systemP = (currentUsage.system - prevUsage.system) / cpusTimeElapsed;
	prevProcData = {
		time: currentTime,
		usage: currentUsage
	};
	return {
		user,
		system,
		userP,
		systemP
	};
}
/**
* Returns memory data as absolute values
*/
function getMemoryData() {
	const total = (0, os.totalmem)();
	const free = (0, os.freemem)();
	const used = total - free;
	const freeP = free / total;
	return {
		used,
		free,
		usedP: used / total,
		freeP
	};
}
/**
* Returns process memory RSS
* The Resident Set Size, is the amount of space occupied in the main memory device (that is a subset of the total allocated memory) for the process,
* including all C++ and JavaScript objects and code.
*/
function getProcessMemoryData() {
	if (process.memoryUsage.rss) return process.memoryUsage.rss();
	return process.memoryUsage().rss;
}
exports.getCpuUsageData = getCpuUsageData;
exports.getMemoryData = getMemoryData;
exports.getProcessCpuUsageData = getProcessCpuUsageData;
exports.getProcessMemoryData = getProcessMemoryData;

//# sourceMappingURL=common.cjs.map