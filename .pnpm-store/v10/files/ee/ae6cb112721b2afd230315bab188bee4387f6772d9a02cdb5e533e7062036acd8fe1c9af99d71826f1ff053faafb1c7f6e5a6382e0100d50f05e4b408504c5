"use strict";
// src/semconv.ts
/**
* A database operation parameter, with `<key>` being the parameter name, and the attribute value being a string representation of the parameter value.
*
* @example someval
* @example 55
*
* @note For example, a client-side maximum number of rows to read from the database
* **MAY** be recorded as the `db.operation.parameter.max_rows` attribute.
*
* `db.query.text` parameters **SHOULD** be captured using `db.query.parameter.<key>`
* instead of `db.operation.parameter.<key>`.
*
* @experimental This attribute is experimental and is subject to breaking changes in minor releases of `@opentelemetry/semantic-conventions`.
*/
const ATTR_DB_OPERATION_PARAMETER = (key) => `db.operation.parameter.${key}`;
/**
* The database domain associated with the connection.
*/
const ATTR_ORACLE_DB_DOMAIN = "oracle.db.domain";
/**
* The instance name associated with the connection in an Oracle Real
* Application Clusters environment.
*/
const ATTR_ORACLE_DB_INSTANCE_NAME = "oracle.db.instance.name";
/**
* The database name associated with the connection.
*/
const ATTR_ORACLE_DB_NAME = "oracle.db.name";
/**
* The pluggable database (PDB) name associated with the connection.
*/
const ATTR_ORACLE_DB_PDB = "oracle.db.pdb";
/**
* The service name currently associated with the database connection.
*/
const ATTR_ORACLE_DB_SERVICE = "oracle.db.service";
/**
* The state of a connection in the pool
*
* @example idle
*
* @experimental This attribute is experimental and is subject to breaking changes in minor releases of `@opentelemetry/semantic-conventions`.
*/
const ATTR_DB_CLIENT_CONNECTION_STATE = "db.client.connection.state";
/**
* Enum value "used" for attribute {@link ATTR_DB_CLIENT_CONNECTION_STATE}.
*/
const DB_CLIENT_CONNECTION_STATE_VALUE_USED = "used";
/**
* Enum value "idle" for attribute {@link ATTR_DB_CLIENT_CONNECTION_STATE}.
*/
const DB_CLIENT_CONNECTION_STATE_VALUE_IDLE = "idle";
/**
* The name of the connection pool; unique within the instrumented application. In case the connection pool implementation doesn't provide a name, instrumentation **SHOULD** use a combination of parameters that would make the name unique, for example, combining attributes `server.address`, `server.port`, and `db.namespace`, formatted as `server.address:server.port/db.namespace`. Instrumentations that generate connection pool name following different patterns **SHOULD** document it.
*
* @example myDataSource
*
* @experimental This attribute is experimental and is subject to breaking changes in minor releases of `@opentelemetry/semantic-conventions`.
*/
const ATTR_DB_CLIENT_CONNECTION_POOL_NAME = "db.client.connection.pool.name";
/**
* The number of connections that are currently in state described by the `state` attribute.
*
* @experimental This metric is experimental and is subject to breaking changes in minor releases of `@opentelemetry/semantic-conventions`.
*/
const METRIC_DB_CLIENT_CONNECTION_COUNT = "db.client.connection.count";
/**
* The number of current pending requests for an open connection.
*
* @experimental This metric is experimental and is subject to breaking changes in minor releases of `@opentelemetry/semantic-conventions`.
*/
const METRIC_DB_CLIENT_CONNECTION_PENDING_REQUESTS = "db.client.connection.pending_requests";
/**
* The number of connection timeouts that have occurred trying to obtain a connection from the pool.
*
* @experimental This metric is experimental and is subject to breaking changes in minor releases of `@opentelemetry/semantic-conventions`.
*/
const METRIC_DB_CLIENT_CONNECTION_TIMEOUTS = "db.client.connection.timeouts";
/**
* Enum value "oracle.db" for attribute {@link ATTR_DB_SYSTEM_NAME}.
*
* [Oracle Database](https://www.oracle.com/database/)
*
* @experimental This enum value is experimental and is subject to breaking changes in minor releases of `@opentelemetry/semantic-conventions`.
*/
const DB_SYSTEM_NAME_VALUE_ORACLE_DB = "oracle.db";
exports.ATTR_DB_CLIENT_CONNECTION_POOL_NAME = ATTR_DB_CLIENT_CONNECTION_POOL_NAME;
exports.ATTR_DB_CLIENT_CONNECTION_STATE = ATTR_DB_CLIENT_CONNECTION_STATE;
exports.ATTR_DB_OPERATION_PARAMETER = ATTR_DB_OPERATION_PARAMETER;
exports.ATTR_ORACLE_DB_DOMAIN = ATTR_ORACLE_DB_DOMAIN;
exports.ATTR_ORACLE_DB_INSTANCE_NAME = ATTR_ORACLE_DB_INSTANCE_NAME;
exports.ATTR_ORACLE_DB_NAME = ATTR_ORACLE_DB_NAME;
exports.ATTR_ORACLE_DB_PDB = ATTR_ORACLE_DB_PDB;
exports.ATTR_ORACLE_DB_SERVICE = ATTR_ORACLE_DB_SERVICE;
exports.DB_CLIENT_CONNECTION_STATE_VALUE_IDLE = DB_CLIENT_CONNECTION_STATE_VALUE_IDLE;
exports.DB_CLIENT_CONNECTION_STATE_VALUE_USED = DB_CLIENT_CONNECTION_STATE_VALUE_USED;
exports.DB_SYSTEM_NAME_VALUE_ORACLE_DB = DB_SYSTEM_NAME_VALUE_ORACLE_DB;
exports.METRIC_DB_CLIENT_CONNECTION_COUNT = METRIC_DB_CLIENT_CONNECTION_COUNT;
exports.METRIC_DB_CLIENT_CONNECTION_PENDING_REQUESTS = METRIC_DB_CLIENT_CONNECTION_PENDING_REQUESTS;
exports.METRIC_DB_CLIENT_CONNECTION_TIMEOUTS = METRIC_DB_CLIENT_CONNECTION_TIMEOUTS;

//# sourceMappingURL=semconv.cjs.map