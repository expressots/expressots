// src/create-service-client-constructor.ts
/**
* Creates a unary service client constructor that, when instantiated, does not serialize/deserialize anything.
* Allows for passing in {@link Buffer} directly, serialization can be handled via protobufjs or custom implementations.
*
* @param path service path
* @param name service name
*/
async function createServiceClientConstructor(path, name) {
	const serviceDefinition = { export: {
		path,
		requestStream: false,
		responseStream: false,
		requestSerialize: (arg) => {
			return arg;
		},
		requestDeserialize: (arg) => {
			return arg;
		},
		responseSerialize: (arg) => {
			return arg;
		},
		responseDeserialize: (arg) => {
			return arg;
		}
	} };
	const { makeGenericClientConstructor } = await import("@grpc/grpc-js");
	return makeGenericClientConstructor(serviceDefinition, name);
}
exports.createServiceClientConstructor = createServiceClientConstructor;

//# sourceMappingURL=create-service-client-constructor.cjs.map