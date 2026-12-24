"use strict";
const require_semconv = require("../semconv.cjs");
let _opentelemetry_api = require("@opentelemetry/api");
// src/services/stepfunctions.ts
var StepFunctionsServiceExtension = class {
	requestPreSpanHook(request, _config) {
		const stateMachineArn = request.commandInput?.stateMachineArn;
		const activityArn = request.commandInput?.activityArn;
		const spanKind = _opentelemetry_api.SpanKind.CLIENT;
		const spanAttributes = {};
		if (stateMachineArn) spanAttributes[require_semconv.ATTR_AWS_STEP_FUNCTIONS_STATE_MACHINE_ARN] = stateMachineArn;
		if (activityArn) spanAttributes[require_semconv.ATTR_AWS_STEP_FUNCTIONS_ACTIVITY_ARN] = activityArn;
		return {
			isIncoming: false,
			spanAttributes,
			spanKind
		};
	}
};
exports.StepFunctionsServiceExtension = StepFunctionsServiceExtension;

//# sourceMappingURL=stepfunctions.cjs.map