import { ATTR_AWS_LOG_GROUP_NAMES, ATTR_CLOUD_PLATFORM, ATTR_CLOUD_PROVIDER, ATTR_CLOUD_REGION, ATTR_FAAS_INSTANCE, ATTR_FAAS_MAX_MEMORY, ATTR_FAAS_NAME, ATTR_FAAS_VERSION, CLOUD_PLATFORM_VALUE_AWS_LAMBDA } from "../semconv.mjs";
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
			[ATTR_CLOUD_PROVIDER]: "aws",
			[ATTR_CLOUD_PLATFORM]: CLOUD_PLATFORM_VALUE_AWS_LAMBDA,
			[ATTR_CLOUD_REGION]: region,
			[ATTR_FAAS_NAME]: functionName,
			[ATTR_FAAS_VERSION]: functionVersion,
			[ATTR_FAAS_MAX_MEMORY]: parseInt(memorySize) * 1024 * 1024
		};
		if (logGroupName) attributes[ATTR_AWS_LOG_GROUP_NAMES] = [logGroupName];
		if (logStreamName) attributes[ATTR_FAAS_INSTANCE] = logStreamName;
		return { attributes };
	}
};
const awsLambdaDetector = new AwsLambdaDetector();
export { AwsLambdaDetector, awsLambdaDetector };

//# sourceMappingURL=AwsLambdaDetector.mjs.map