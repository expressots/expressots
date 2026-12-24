"use strict";
const require_semconv = require("../semconv.cjs");
let _opentelemetry_api = require("@opentelemetry/api");
let _opentelemetry_semantic_conventions = require("@opentelemetry/semantic-conventions");
// src/services/dynamodb.ts
var DynamodbServiceExtension = class {
	toArray(values) {
		return Array.isArray(values) ? values : [values];
	}
	requestPreSpanHook(normalizedRequest, config, diag) {
		const spanKind = _opentelemetry_api.SpanKind.CLIENT;
		let spanName;
		const isIncoming = false;
		const operation = normalizedRequest.commandName;
		const tableName = normalizedRequest.commandInput?.TableName;
		const spanAttributes = {};
		spanAttributes[_opentelemetry_semantic_conventions.ATTR_DB_SYSTEM_NAME] = require_semconv.DB_SYSTEM_NAME_VALUE_DYNAMODB;
		spanAttributes[_opentelemetry_semantic_conventions.ATTR_DB_NAMESPACE] = tableName;
		spanAttributes[_opentelemetry_semantic_conventions.ATTR_DB_OPERATION_NAME] = operation;
		if (config.dynamoDBStatementSerializer) try {
			const sanitizedStatement = config.dynamoDBStatementSerializer(operation, normalizedRequest.commandInput);
			if (typeof sanitizedStatement === "string") spanAttributes[_opentelemetry_semantic_conventions.ATTR_DB_QUERY_TEXT] = sanitizedStatement;
		} catch (err) {
			diag.error("failed to sanitize DynamoDB statement", err);
		}
		if (normalizedRequest.commandInput?.TableName) spanAttributes[require_semconv.ATTR_AWS_DYNAMODB_TABLE_NAMES] = [normalizedRequest.commandInput.TableName];
		else if (normalizedRequest.commandInput?.RequestItems) spanAttributes[require_semconv.ATTR_AWS_DYNAMODB_TABLE_NAMES] = Object.keys(normalizedRequest.commandInput.RequestItems);
		if (operation === "CreateTable" || operation === "UpdateTable") {
			if (normalizedRequest.commandInput?.ProvisionedThroughput) {
				spanAttributes[require_semconv.ATTR_AWS_DYNAMODB_PROVISIONED_READ_CAPACITY] = normalizedRequest.commandInput.ProvisionedThroughput.ReadCapacityUnits;
				spanAttributes[require_semconv.ATTR_AWS_DYNAMODB_PROVISIONED_WRITE_CAPACITY] = normalizedRequest.commandInput.ProvisionedThroughput.WriteCapacityUnits;
			}
		}
		if (operation === "GetItem" || operation === "Scan" || operation === "Query") {
			if (normalizedRequest.commandInput?.ConsistentRead) spanAttributes[require_semconv.ATTR_AWS_DYNAMODB_CONSISTENT_READ] = normalizedRequest.commandInput.ConsistentRead;
		}
		if (operation === "Query" || operation === "Scan") {
			if (normalizedRequest.commandInput?.ProjectionExpression) spanAttributes[require_semconv.ATTR_AWS_DYNAMODB_PROJECTION] = normalizedRequest.commandInput.ProjectionExpression;
		}
		if (operation === "CreateTable") {
			if (normalizedRequest.commandInput?.GlobalSecondaryIndexes) spanAttributes[require_semconv.ATTR_AWS_DYNAMODB_GLOBAL_SECONDARY_INDEXES] = this.toArray(normalizedRequest.commandInput.GlobalSecondaryIndexes).map((x) => JSON.stringify(x));
			if (normalizedRequest.commandInput?.LocalSecondaryIndexes) spanAttributes[require_semconv.ATTR_AWS_DYNAMODB_LOCAL_SECONDARY_INDEXES] = this.toArray(normalizedRequest.commandInput.LocalSecondaryIndexes).map((x) => JSON.stringify(x));
		}
		if (operation === "ListTables" || operation === "Query" || operation === "Scan") {
			if (normalizedRequest.commandInput?.Limit) spanAttributes[require_semconv.ATTR_AWS_DYNAMODB_LIMIT] = normalizedRequest.commandInput.Limit;
		}
		if (operation === "ListTables") {
			if (normalizedRequest.commandInput?.ExclusiveStartTableName) spanAttributes[require_semconv.ATTR_AWS_DYNAMODB_EXCLUSIVE_START_TABLE] = normalizedRequest.commandInput.ExclusiveStartTableName;
		}
		if (operation === "Query") {
			if (normalizedRequest.commandInput?.ScanIndexForward) spanAttributes[require_semconv.ATTR_AWS_DYNAMODB_SCAN_FORWARD] = normalizedRequest.commandInput.ScanIndexForward;
			if (normalizedRequest.commandInput?.IndexName) spanAttributes[require_semconv.ATTR_AWS_DYNAMODB_INDEX_NAME] = normalizedRequest.commandInput.IndexName;
			if (normalizedRequest.commandInput?.Select) spanAttributes[require_semconv.ATTR_AWS_DYNAMODB_SELECT] = normalizedRequest.commandInput.Select;
		}
		if (operation === "Scan") {
			if (normalizedRequest.commandInput?.Segment) spanAttributes[require_semconv.ATTR_AWS_DYNAMODB_SEGMENT] = normalizedRequest.commandInput?.Segment;
			if (normalizedRequest.commandInput?.TotalSegments) spanAttributes[require_semconv.ATTR_AWS_DYNAMODB_TOTAL_SEGMENTS] = normalizedRequest.commandInput?.TotalSegments;
			if (normalizedRequest.commandInput?.IndexName) spanAttributes[require_semconv.ATTR_AWS_DYNAMODB_INDEX_NAME] = normalizedRequest.commandInput.IndexName;
			if (normalizedRequest.commandInput?.Select) spanAttributes[require_semconv.ATTR_AWS_DYNAMODB_SELECT] = normalizedRequest.commandInput.Select;
		}
		if (operation === "UpdateTable") {
			if (normalizedRequest.commandInput?.AttributeDefinitions) spanAttributes[require_semconv.ATTR_AWS_DYNAMODB_ATTRIBUTE_DEFINITIONS] = this.toArray(normalizedRequest.commandInput.AttributeDefinitions).map((x) => JSON.stringify(x));
			if (normalizedRequest.commandInput?.GlobalSecondaryIndexUpdates) spanAttributes[require_semconv.ATTR_AWS_DYNAMODB_GLOBAL_SECONDARY_INDEX_UPDATES] = this.toArray(normalizedRequest.commandInput.GlobalSecondaryIndexUpdates).map((x) => JSON.stringify(x));
		}
		return {
			isIncoming,
			spanAttributes,
			spanKind,
			spanName
		};
	}
	responseHook(response, span, _tracer, _config) {
		if (response.data?.ConsumedCapacity) span.setAttribute(require_semconv.ATTR_AWS_DYNAMODB_CONSUMED_CAPACITY, toArray(response.data.ConsumedCapacity).map((x) => JSON.stringify(x)));
		if (response.data?.ItemCollectionMetrics) span.setAttribute(require_semconv.ATTR_AWS_DYNAMODB_ITEM_COLLECTION_METRICS, this.toArray(response.data.ItemCollectionMetrics).map((x) => JSON.stringify(x)));
		if (response.data?.TableNames) span.setAttribute(require_semconv.ATTR_AWS_DYNAMODB_TABLE_COUNT, response.data?.TableNames.length);
		if (response.data?.Count) span.setAttribute(require_semconv.ATTR_AWS_DYNAMODB_COUNT, response.data?.Count);
		if (response.data?.ScannedCount) span.setAttribute(require_semconv.ATTR_AWS_DYNAMODB_SCANNED_COUNT, response.data?.ScannedCount);
	}
};
function toArray(values) {
	return Array.isArray(values) ? values : [values];
}
exports.DynamodbServiceExtension = DynamodbServiceExtension;

//# sourceMappingURL=dynamodb.cjs.map