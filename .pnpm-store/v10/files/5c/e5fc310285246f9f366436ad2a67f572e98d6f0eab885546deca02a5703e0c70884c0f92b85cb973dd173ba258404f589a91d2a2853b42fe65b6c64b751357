import { ATTR_AWS_STEP_FUNCTIONS_ACTIVITY_ARN, ATTR_AWS_STEP_FUNCTIONS_STATE_MACHINE_ARN } from "../semconv.mjs";
import { SpanKind } from "@opentelemetry/api";
// src/services/stepfunctions.ts
var StepFunctionsServiceExtension = class {
	requestPreSpanHook(request, _config) {
		const stateMachineArn = request.commandInput?.stateMachineArn;
		const activityArn = request.commandInput?.activityArn;
		const spanKind = SpanKind.CLIENT;
		const spanAttributes = {};
		if (stateMachineArn) spanAttributes[ATTR_AWS_STEP_FUNCTIONS_STATE_MACHINE_ARN] = stateMachineArn;
		if (activityArn) spanAttributes[ATTR_AWS_STEP_FUNCTIONS_ACTIVITY_ARN] = activityArn;
		return {
			isIncoming: false,
			spanAttributes,
			spanKind
		};
	}
};
export { StepFunctionsServiceExtension };

//# sourceMappingURL=stepfunctions.mjs.map