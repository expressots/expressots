import { ATTR_AWS_DYNAMODB_ATTRIBUTE_DEFINITIONS, ATTR_AWS_DYNAMODB_CONSISTENT_READ, ATTR_AWS_DYNAMODB_CONSUMED_CAPACITY, ATTR_AWS_DYNAMODB_COUNT, ATTR_AWS_DYNAMODB_EXCLUSIVE_START_TABLE, ATTR_AWS_DYNAMODB_GLOBAL_SECONDARY_INDEXES, ATTR_AWS_DYNAMODB_GLOBAL_SECONDARY_INDEX_UPDATES, ATTR_AWS_DYNAMODB_INDEX_NAME, ATTR_AWS_DYNAMODB_ITEM_COLLECTION_METRICS, ATTR_AWS_DYNAMODB_LIMIT, ATTR_AWS_DYNAMODB_LOCAL_SECONDARY_INDEXES, ATTR_AWS_DYNAMODB_PROJECTION, ATTR_AWS_DYNAMODB_PROVISIONED_READ_CAPACITY, ATTR_AWS_DYNAMODB_PROVISIONED_WRITE_CAPACITY, ATTR_AWS_DYNAMODB_SCANNED_COUNT, ATTR_AWS_DYNAMODB_SCAN_FORWARD, ATTR_AWS_DYNAMODB_SEGMENT, ATTR_AWS_DYNAMODB_SELECT, ATTR_AWS_DYNAMODB_TABLE_COUNT, ATTR_AWS_DYNAMODB_TABLE_NAMES, ATTR_AWS_DYNAMODB_TOTAL_SEGMENTS, DB_SYSTEM_NAME_VALUE_DYNAMODB } from "../semconv.mjs";
import { SpanKind } from "@opentelemetry/api";
import { ATTR_DB_NAMESPACE, ATTR_DB_OPERATION_NAME, ATTR_DB_QUERY_TEXT, ATTR_DB_SYSTEM_NAME } from "@opentelemetry/semantic-conventions";
// src/services/dynamodb.ts
var DynamodbServiceExtension = class {
	toArray(values) {
		return Array.isArray(values) ? values : [values];
	}
	requestPreSpanHook(normalizedRequest, config, diag) {
		const spanKind = SpanKind.CLIENT;
		let spanName;
		const isIncoming = false;
		const operation = normalizedRequest.commandName;
		const tableName = normalizedRequest.commandInput?.TableName;
		const spanAttributes = {};
		spanAttributes[ATTR_DB_SYSTEM_NAME] = DB_SYSTEM_NAME_VALUE_DYNAMODB;
		spanAttributes[ATTR_DB_NAMESPACE] = tableName;
		spanAttributes[ATTR_DB_OPERATION_NAME] = operation;
		if (config.dynamoDBStatementSerializer) try {
			const sanitizedStatement = config.dynamoDBStatementSerializer(operation, normalizedRequest.commandInput);
			if (typeof sanitizedStatement === "string") spanAttributes[ATTR_DB_QUERY_TEXT] = sanitizedStatement;
		} catch (err) {
			diag.error("failed to sanitize DynamoDB statement", err);
		}
		if (normalizedRequest.commandInput?.TableName) spanAttributes[ATTR_AWS_DYNAMODB_TABLE_NAMES] = [normalizedRequest.commandInput.TableName];
		else if (normalizedRequest.commandInput?.RequestItems) spanAttributes[ATTR_AWS_DYNAMODB_TABLE_NAMES] = Object.keys(normalizedRequest.commandInput.RequestItems);
		if (operation === "CreateTable" || operation === "UpdateTable") {
			if (normalizedRequest.commandInput?.ProvisionedThroughput) {
				spanAttributes[ATTR_AWS_DYNAMODB_PROVISIONED_READ_CAPACITY] = normalizedRequest.commandInput.ProvisionedThroughput.ReadCapacityUnits;
				spanAttributes[ATTR_AWS_DYNAMODB_PROVISIONED_WRITE_CAPACITY] = normalizedRequest.commandInput.ProvisionedThroughput.WriteCapacityUnits;
			}
		}
		if (operation === "GetItem" || operation === "Scan" || operation === "Query") {
			if (normalizedRequest.commandInput?.ConsistentRead) spanAttributes[ATTR_AWS_DYNAMODB_CONSISTENT_READ] = normalizedRequest.commandInput.ConsistentRead;
		}
		if (operation === "Query" || operation === "Scan") {
			if (normalizedRequest.commandInput?.ProjectionExpression) spanAttributes[ATTR_AWS_DYNAMODB_PROJECTION] = normalizedRequest.commandInput.ProjectionExpression;
		}
		if (operation === "CreateTable") {
			if (normalizedRequest.commandInput?.GlobalSecondaryIndexes) spanAttributes[ATTR_AWS_DYNAMODB_GLOBAL_SECONDARY_INDEXES] = this.toArray(normalizedRequest.commandInput.GlobalSecondaryIndexes).map((x) => JSON.stringify(x));
			if (normalizedRequest.commandInput?.LocalSecondaryIndexes) spanAttributes[ATTR_AWS_DYNAMODB_LOCAL_SECONDARY_INDEXES] = this.toArray(normalizedRequest.commandInput.LocalSecondaryIndexes).map((x) => JSON.stringify(x));
		}
		if (operation === "ListTables" || operation === "Query" || operation === "Scan") {
			if (normalizedRequest.commandInput?.Limit) spanAttributes[ATTR_AWS_DYNAMODB_LIMIT] = normalizedRequest.commandInput.Limit;
		}
		if (operation === "ListTables") {
			if (normalizedRequest.commandInput?.ExclusiveStartTableName) spanAttributes[ATTR_AWS_DYNAMODB_EXCLUSIVE_START_TABLE] = normalizedRequest.commandInput.ExclusiveStartTableName;
		}
		if (operation === "Query") {
			if (normalizedRequest.commandInput?.ScanIndexForward) spanAttributes[ATTR_AWS_DYNAMODB_SCAN_FORWARD] = normalizedRequest.commandInput.ScanIndexForward;
			if (normalizedRequest.commandInput?.IndexName) spanAttributes[ATTR_AWS_DYNAMODB_INDEX_NAME] = normalizedRequest.commandInput.IndexName;
			if (normalizedRequest.commandInput?.Select) spanAttributes[ATTR_AWS_DYNAMODB_SELECT] = normalizedRequest.commandInput.Select;
		}
		if (operation === "Scan") {
			if (normalizedRequest.commandInput?.Segment) spanAttributes[ATTR_AWS_DYNAMODB_SEGMENT] = normalizedRequest.commandInput?.Segment;
			if (normalizedRequest.commandInput?.TotalSegments) spanAttributes[ATTR_AWS_DYNAMODB_TOTAL_SEGMENTS] = normalizedRequest.commandInput?.TotalSegments;
			if (normalizedRequest.commandInput?.IndexName) spanAttributes[ATTR_AWS_DYNAMODB_INDEX_NAME] = normalizedRequest.commandInput.IndexName;
			if (normalizedRequest.commandInput?.Select) spanAttributes[ATTR_AWS_DYNAMODB_SELECT] = normalizedRequest.commandInput.Select;
		}
		if (operation === "UpdateTable") {
			if (normalizedRequest.commandInput?.AttributeDefinitions) spanAttributes[ATTR_AWS_DYNAMODB_ATTRIBUTE_DEFINITIONS] = this.toArray(normalizedRequest.commandInput.AttributeDefinitions).map((x) => JSON.stringify(x));
			if (normalizedRequest.commandInput?.GlobalSecondaryIndexUpdates) spanAttributes[ATTR_AWS_DYNAMODB_GLOBAL_SECONDARY_INDEX_UPDATES] = this.toArray(normalizedRequest.commandInput.GlobalSecondaryIndexUpdates).map((x) => JSON.stringify(x));
		}
		return {
			isIncoming,
			spanAttributes,
			spanKind,
			spanName
		};
	}
	responseHook(response, span, _tracer, _config) {
		if (response.data?.ConsumedCapacity) span.setAttribute(ATTR_AWS_DYNAMODB_CONSUMED_CAPACITY, toArray(response.data.ConsumedCapacity).map((x) => JSON.stringify(x)));
		if (response.data?.ItemCollectionMetrics) span.setAttribute(ATTR_AWS_DYNAMODB_ITEM_COLLECTION_METRICS, this.toArray(response.data.ItemCollectionMetrics).map((x) => JSON.stringify(x)));
		if (response.data?.TableNames) span.setAttribute(ATTR_AWS_DYNAMODB_TABLE_COUNT, response.data?.TableNames.length);
		if (response.data?.Count) span.setAttribute(ATTR_AWS_DYNAMODB_COUNT, response.data?.Count);
		if (response.data?.ScannedCount) span.setAttribute(ATTR_AWS_DYNAMODB_SCANNED_COUNT, response.data?.ScannedCount);
	}
};
function toArray(values) {
	return Array.isArray(values) ? values : [values];
}
export { DynamodbServiceExtension };

//# sourceMappingURL=dynamodb.mjs.map