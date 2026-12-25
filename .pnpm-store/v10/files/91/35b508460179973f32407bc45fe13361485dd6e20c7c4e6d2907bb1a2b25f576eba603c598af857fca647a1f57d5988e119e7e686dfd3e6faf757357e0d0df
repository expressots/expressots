"use strict";
// src/semconv.ts
/**
* The name of the connection pool; unique within the instrumented application. In case the connection pool implementation doesn't provide a name, instrumentation **SHOULD** use a combination of parameters that would make the name unique, for example, combining attributes `server.address`, `server.port`, and `db.namespace`, formatted as `server.address:server.port/db.namespace`. Instrumentations that generate connection pool name following different patterns **SHOULD** document it.
*
* @example myDataSource
*
* @experimental This attribute is experimental and is subject to breaking changes in minor releases of `@opentelemetry/semantic-conventions`.
*/
const ATTR_DB_CLIENT_CONNECTION_POOL_NAME = "db.client.connection.pool.name";
/**
* The state of a connection in the pool
*
* @example idle
*
* @experimental This attribute is experimental and is subject to breaking changes in minor releases of `@opentelemetry/semantic-conventions`.
*/
const ATTR_DB_CLIENT_CONNECTION_STATE = "db.client.connection.state";
/**
* Enum value "idle" for attribute {@link ATTR_DB_CLIENT_CONNECTION_STATE}.
*
* @experimental This enum value is experimental and is subject to breaking changes in minor releases of `@opentelemetry/semantic-conventions`.
*/
const DB_CLIENT_CONNECTION_STATE_VALUE_IDLE = "idle";
/**
* Enum value "used" for attribute {@link ATTR_DB_CLIENT_CONNECTION_STATE}.
*
* @experimental This enum value is experimental and is subject to breaking changes in minor releases of `@opentelemetry/semantic-conventions`.
*/
const DB_CLIENT_CONNECTION_STATE_VALUE_USED = "used";
/**
* Enum value "mongodb" for attribute {@link ATTR_DB_SYSTEM_NAME}.
*
* [MongoDB](https://www.mongodb.com/)
*
* @experimental This enum value is experimental and is subject to breaking changes in minor releases of `@opentelemetry/semantic-conventions`.
*/
const DB_SYSTEM_NAME_VALUE_MONGODB = "mongodb";
/**
* The number of connections that are currently in state described by the `state` attribute.
*
* @experimental This metric is experimental and is subject to breaking changes in minor releases of `@opentelemetry/semantic-conventions`.
*/
const METRIC_DB_CLIENT_CONNECTION_COUNT = "db.client.connection.count";
exports.ATTR_DB_CLIENT_CONNECTION_POOL_NAME = ATTR_DB_CLIENT_CONNECTION_POOL_NAME;
exports.ATTR_DB_CLIENT_CONNECTION_STATE = ATTR_DB_CLIENT_CONNECTION_STATE;
exports.DB_CLIENT_CONNECTION_STATE_VALUE_IDLE = DB_CLIENT_CONNECTION_STATE_VALUE_IDLE;
exports.DB_CLIENT_CONNECTION_STATE_VALUE_USED = DB_CLIENT_CONNECTION_STATE_VALUE_USED;
exports.DB_SYSTEM_NAME_VALUE_MONGODB = DB_SYSTEM_NAME_VALUE_MONGODB;
exports.METRIC_DB_CLIENT_CONNECTION_COUNT = METRIC_DB_CLIENT_CONNECTION_COUNT;

//# sourceMappingURL=semconv.cjs.map