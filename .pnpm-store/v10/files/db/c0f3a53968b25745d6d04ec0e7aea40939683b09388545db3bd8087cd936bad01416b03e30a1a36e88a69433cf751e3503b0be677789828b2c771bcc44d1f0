"use strict";
const require_semconv = require("../semconv.cjs");
// src/detectors/AwsLambdaDetector.ts
/**
* The AwsLambdaDetector can be used to detect if a process is running in AWS Lambda
* and return a {@link Resource} populated with data about the environment.
* Returns an empty Resource if detection fails.
*/
var AwsLambdaDetector = class {
	detect() {
		if (!process.env.AWS_EXECUTION_ENV?.startsWith("AWS_Lambda_")) return {};
		const region = process.env.AWS_REGION;
		const functionName = process.env.AWS_LAMBDA_FUNCTION_NAME;
		const functionVersion = process.env.AWS_LAMBDA_FUNCTION_VERSION;
		const memorySize = process.env.AWS_LAMBDA_FUNCTION_MEMORY_SIZE;
		const logGroupName = process.env.AWS_LAMBDA_LOG_GROUP_NAME;
		const logStreamName = process.env.AWS_LAMBDA_LOG_STREAM_NAME;
		const attributes = {
			[require_semconv.ATTR_CLOUD_PROVIDER]: "aws",
			[require_semconv.ATTR_CLOUD_PLATFORM]: require_semconv.CLOUD_PLATFORM_VALUE_AWS_LAMBDA,
			[require_semconv.ATTR_CLOUD_REGION]: region,
			[require_semconv.ATTR_FAAS_NAME]: functionName,
			[require_semconv.ATTR_FAAS_VERSION]: functionVersion,
			[require_semconv.ATTR_FAAS_MAX_MEMORY]: parseInt(memorySize) * 1024 * 1024
		};
		if (logGroupName) attributes[require_semconv.ATTR_AWS_LOG_GROUP_NAMES] = [logGroupName];
		if (logStreamName) attributes[require_semconv.ATTR_FAAS_INSTANCE] = logStreamName;
		return { attributes };
	}
};
const awsLambdaDetector = new AwsLambdaDetector();
exports.AwsLambdaDetector = AwsLambdaDetector;
exports.awsLambdaDetector = awsLambdaDetector;

//# sourceMappingURL=AwsLambdaDetector.cjs.map