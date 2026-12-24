"use strict";
// src/semconv.ts
/**
* The OpenTelemetry schema URL for GenAI semantic conventions.
*
* Uses the latest published `semantic-conventions-genai` release schema URL
* (`v0.1.0`) while tracking post-`v0.1.0` metric updates from commit `f6929856`
* (`error.type` on inference usage counters and updated duration bucket
* boundaries). Update to `0.2.0-dev` once `v0.2.0` is released.
*/
const GEN_AI_SCHEMA_URL = "https://opentelemetry.io/schemas/semconv-genai-dev/0.1.0-dev";
/**
* The name of the operation being performed.
*
* @example chat
* @example text_completion
* @example embeddings
* @example generate_content
* @example execute_tool
*/
const ATTR_GEN_AI_OPERATION_NAME = "gen_ai.operation.name";
/**
* The Generative AI provider as identified by the client or server instrumentation.
*
* @example openai
* @example anthropic
* @example aws.bedrock
* @example gcp.gemini
*/
const ATTR_GEN_AI_PROVIDER_NAME = "gen_ai.provider.name";
/**
* The name of the GenAI model a request is being made to.
*
* @example gpt-4o
* @example claude-3-5-sonnet-20241022
* @example gemini-1.5-pro
*/
const ATTR_GEN_AI_REQUEST_MODEL = "gen_ai.request.model";
/**
* The temperature setting for the GenAI request.
*
* @example 0.7
*/
const ATTR_GEN_AI_REQUEST_TEMPERATURE = "gen_ai.request.temperature";
/**
* The top_p sampling setting for the GenAI request.
*
* @example 0.95
*/
const ATTR_GEN_AI_REQUEST_TOP_P = "gen_ai.request.top_p";
/**
* The top_k sampling setting for the GenAI request.
*
* @example 40
*/
const ATTR_GEN_AI_REQUEST_TOP_K = "gen_ai.request.top_k";
/**
* The maximum number of tokens the model should generate in response.
*
* @example 4096
*/
const ATTR_GEN_AI_REQUEST_MAX_TOKENS = "gen_ai.request.max_tokens";
/**
* List of sequences that will cause the model to stop generating tokens.
*
* @example ["\n\n", "STOP"]
*/
const ATTR_GEN_AI_REQUEST_STOP_SEQUENCES = "gen_ai.request.stop_sequences";
/**
* The frequency penalty setting for the GenAI request.
*
* @example 0.5
*/
const ATTR_GEN_AI_REQUEST_FREQUENCY_PENALTY = "gen_ai.request.frequency_penalty";
/**
* The presence penalty setting for the GenAI request.
*
* @example 0.5
*/
const ATTR_GEN_AI_REQUEST_PRESENCE_PENALTY = "gen_ai.request.presence_penalty";
/**
* The number of choices requested by the client.
*
* @example 1
*/
const ATTR_GEN_AI_REQUEST_CHOICE_COUNT = "gen_ai.request.choice.count";
/**
* Requests with same seed value more likely to return same result.
*
* @example 42
*/
const ATTR_GEN_AI_REQUEST_SEED = "gen_ai.request.seed";
/**
* The target modalities/formats of the generated response.
*
* @example ["text"]
*/
const ATTR_GEN_AI_REQUEST_ENCODING_FORMATS = "gen_ai.request.encoding_formats";
/**
* The number of dimensions the resulting output embeddings should have.
*
* @example 512
* @example 1536
*/
const ATTR_GEN_AI_EMBEDDINGS_DIMENSION_COUNT = "gen_ai.embeddings.dimension.count";
/**
* The unique identifier for a GenAI response.
*
* @example chatcmpl-123
* @example msg_01XyZ...
*/
const ATTR_GEN_AI_RESPONSE_ID = "gen_ai.response.id";
/**
* The name of the model that generated the response.
*
* @example gpt-4o-2024-08-06
*/
const ATTR_GEN_AI_RESPONSE_MODEL = "gen_ai.response.model";
/**
* Array of reasons why the model stopped generating tokens for each response choice.
*
* @example ["stop"]
* @example ["tool_call"]
*/
const ATTR_GEN_AI_RESPONSE_FINISH_REASONS = "gen_ai.response.finish_reasons";
/**
* The number of tokens contained in the request input / prompt.
*
* @example 128
*/
const ATTR_GEN_AI_USAGE_INPUT_TOKENS = "gen_ai.usage.input_tokens";
/**
* The number of tokens contained in the response output / completion.
*
* @example 256
*/
const ATTR_GEN_AI_USAGE_OUTPUT_TOKENS = "gen_ai.usage.output_tokens";
/**
* The number of tokens used for model reasoning / thinking.
*
* @example 128
*/
const ATTR_GEN_AI_USAGE_REASONING_OUTPUT_TOKENS = "gen_ai.usage.reasoning.output_tokens";
/**
* The number of cached tokens read from the prompt cache.
*
* @example 64
*/
const ATTR_GEN_AI_USAGE_CACHE_READ_INPUT_TOKENS = "gen_ai.usage.cache_read.input_tokens";
/**
* The number of tokens written to create the prompt cache.
*
* @example 128
*/
const ATTR_GEN_AI_USAGE_CACHE_WRITE_INPUT_TOKENS = "gen_ai.usage.cache_write.input_tokens";
/**
* The number of text input tokens used in the operation.
*/
const ATTR_GEN_AI_USAGE_TEXT_INPUT_TOKENS = "gen_ai.usage.text.input_tokens";
/**
* The number of text output tokens generated in the operation.
*/
const ATTR_GEN_AI_USAGE_TEXT_OUTPUT_TOKENS = "gen_ai.usage.text.output_tokens";
/**
* The number of cached text input tokens read from the prompt cache.
*/
const ATTR_GEN_AI_USAGE_TEXT_CACHE_READ_INPUT_TOKENS = "gen_ai.usage.text.cache_read.input_tokens";
/**
* The number of image input tokens used in the operation.
*/
const ATTR_GEN_AI_USAGE_IMAGE_INPUT_TOKENS = "gen_ai.usage.image.input_tokens";
/**
* The number of image output tokens generated in the operation.
*/
const ATTR_GEN_AI_USAGE_IMAGE_OUTPUT_TOKENS = "gen_ai.usage.image.output_tokens";
/**
* The number of cached image input tokens read from the prompt cache.
*/
const ATTR_GEN_AI_USAGE_IMAGE_CACHE_READ_INPUT_TOKENS = "gen_ai.usage.image.cache_read.input_tokens";
/**
* The number of audio input tokens used in the operation.
*/
const ATTR_GEN_AI_USAGE_AUDIO_INPUT_TOKENS = "gen_ai.usage.audio.input_tokens";
/**
* The number of audio output tokens generated in the operation.
*/
const ATTR_GEN_AI_USAGE_AUDIO_OUTPUT_TOKENS = "gen_ai.usage.audio.output_tokens";
/**
* The number of cached audio input tokens read from the prompt cache.
*/
const ATTR_GEN_AI_USAGE_AUDIO_CACHE_READ_INPUT_TOKENS = "gen_ai.usage.audio.cache_read.input_tokens";
/**
* The modality of the tokens being counted.
* When the provider does not break usage down by modality and the modality cannot be reliably determined, instrumentations SHOULD report the tokens under the unknown modality.
*
* @example audio
* @example unknown
*/
const ATTR_GEN_AI_TOKEN_MODALITY = "gen_ai.token.modality";
/**
* The chat history provided to the model as an input.
*/
const ATTR_GEN_AI_INPUT_MESSAGES = "gen_ai.input.messages";
/**
* Messages returned by the model where each message represents a specific response choice.
*/
const ATTR_GEN_AI_OUTPUT_MESSAGES = "gen_ai.output.messages";
/**
* System instructions provided to the model.
*/
const ATTR_GEN_AI_SYSTEM_INSTRUCTIONS = "gen_ai.system_instructions";
/**
* The tool definitions available to the model or agent.
*/
const ATTR_GEN_AI_TOOL_DEFINITIONS = "gen_ai.tool.definitions";
/**
* Unique identifier of the previous response when chaining stateful interactions.
*/
const ATTR_GEN_AI_REQUEST_PREVIOUS_RESPONSE_ID = "gen_ai.request.previous_response.id";
/**
* Represents the content type requested by the client.
*/
const ATTR_GEN_AI_OUTPUT_TYPE = "gen_ai.output.type";
/**
* The unique identifier for a conversation (session, thread).
*
* @example conv_5j66UpCpwteGg4YSxUnt7lPY
*/
const ATTR_GEN_AI_CONVERSATION_ID = "gen_ai.conversation.id";
/**
* Indicates whether the conversation was compacted.
*/
const ATTR_GEN_AI_CONVERSATION_COMPACTED = "gen_ai.conversation.compacted";
/**
* The data source identifier used by RAG/agent applications.
*
* @example H7STPQYOND
*/
const ATTR_GEN_AI_DATA_SOURCE_ID = "gen_ai.data_source.id";
/**
* The unique identifier of the GenAI agent.
*
* @example asst_5j66UpCpwteGg4YSxUnt7lPY
*/
const ATTR_GEN_AI_AGENT_ID = "gen_ai.agent.id";
/**
* Human-readable name of the GenAI agent.
*
* @example Math Tutor
*/
const ATTR_GEN_AI_AGENT_NAME = "gen_ai.agent.name";
/**
* Free-form description of the GenAI agent.
*
* @example Helps with math problems
*/
const ATTR_GEN_AI_AGENT_DESCRIPTION = "gen_ai.agent.description";
/**
* Version of the GenAI agent.
*
* @example 1.0.0
*/
const ATTR_GEN_AI_AGENT_VERSION = "gen_ai.agent.version";
/**
* The name of the tool called.
*
* @example get_weather
*/
const ATTR_GEN_AI_TOOL_NAME = "gen_ai.tool.name";
/**
* The description of the tool called.
*/
const ATTR_GEN_AI_TOOL_DESCRIPTION = "gen_ai.tool.description";
/**
* The unique identifier of the tool call.
*
* @example call_VSPygqKTWdrhaFErNvMV18Yl
*/
const ATTR_GEN_AI_TOOL_CALL_ID = "gen_ai.tool.call.id";
/**
* The type classification of the tool.
*
* @example function
* @example extension
* @example datastore
*/
const ATTR_GEN_AI_TOOL_TYPE = "gen_ai.tool.type";
/**
* The parameters passed to the tool call.
*/
const ATTR_GEN_AI_TOOL_CALL_ARGUMENTS = "gen_ai.tool.call.arguments";
/**
* The result returned by the tool call.
*/
const ATTR_GEN_AI_TOOL_CALL_RESULT = "gen_ai.tool.call.result";
/**
* Whether the request was streamed.
*/
const ATTR_GEN_AI_REQUEST_STREAM = "gen_ai.request.stream";
/**
* The reasoning effort or level requested.
*
* @example low
* @example medium
* @example high
*/
const ATTR_GEN_AI_REQUEST_REASONING_LEVEL = "gen_ai.request.reasoning.level";
/**
* Lifecycle status of the GenAI response.
*
* @example queued
* @example in_progress
* @example completed
* @example incomplete
* @example failed
* @example cancelled
*/
const ATTR_GEN_AI_RESPONSE_STATUS = "gen_ai.response.status";
/**
* Time to first chunk in seconds for streaming responses.
*/
const ATTR_GEN_AI_RESPONSE_TIME_TO_FIRST_CHUNK = "gen_ai.response.time_to_first_chunk";
const GEN_AI_OPERATION_NAME_VALUE_CHAT = "chat";
const GEN_AI_OPERATION_NAME_VALUE_EMBEDDINGS = "embeddings";
const GEN_AI_OPERATION_NAME_VALUE_EXECUTE_TOOL = "execute_tool";
const GEN_AI_OPERATION_NAME_VALUE_INVOKE_AGENT = "invoke_agent";
const GEN_AI_OPERATION_NAME_VALUE_INVOKE_WORKFLOW = "invoke_workflow";
const GEN_AI_PROVIDER_NAME_VALUE_OPENAI = "openai";
const GEN_AI_PROVIDER_NAME_VALUE_ANTHROPIC = "anthropic";
const GEN_AI_PROVIDER_NAME_VALUE_AWS_BEDROCK = "aws.bedrock";
const GEN_AI_PROVIDER_NAME_VALUE_GCP_GEN_AI = "gcp.gen_ai";
const GEN_AI_PROVIDER_NAME_VALUE_GCP_VERTEX_AI = "gcp.vertex_ai";
const GEN_AI_PROVIDER_NAME_VALUE_GCP_GEMINI = "gcp.gemini";
const GEN_AI_PROVIDER_NAME_VALUE_AZURE_AI_OPENAI = "azure.ai.openai";
const GEN_AI_PROVIDER_NAME_VALUE_AZURE_AI_INFERENCE = "azure.ai.inference";
const GEN_AI_PROVIDER_NAME_VALUE_COHERE = "cohere";
const GEN_AI_PROVIDER_NAME_VALUE_DEEPSEEK = "deepseek";
const GEN_AI_PROVIDER_NAME_VALUE_GROQ = "groq";
const GEN_AI_PROVIDER_NAME_VALUE_MISTRAL = "mistral";
const GEN_AI_PROVIDER_NAME_VALUE_MOONSHOT_AI = "moonshot_ai";
const GEN_AI_PROVIDER_NAME_VALUE_OLLAMA = "ollama";
const GEN_AI_PROVIDER_NAME_VALUE_IBM_WATSONX_AI = "ibm.watsonx.ai";
const GEN_AI_PROVIDER_NAME_VALUE_PERPLEXITY = "perplexity";
const GEN_AI_PROVIDER_NAME_VALUE_X_AI = "x_ai";
const GEN_AI_TOKEN_MODALITY_VALUE_AUDIO = "audio";
const GEN_AI_TOKEN_MODALITY_VALUE_IMAGE = "image";
const GEN_AI_TOKEN_MODALITY_VALUE_TEXT = "text";
const GEN_AI_TOKEN_MODALITY_VALUE_UNKNOWN = "unknown";
const GEN_AI_FINISH_REASON_VALUE_STOP = "stop";
const GEN_AI_FINISH_REASON_VALUE_LENGTH = "length";
const GEN_AI_FINISH_REASON_VALUE_CONTENT_FILTER = "content_filter";
const GEN_AI_FINISH_REASON_VALUE_TOOL_CALL = "tool_call";
const GEN_AI_FINISH_REASON_VALUE_COMPACTION = "compaction";
const GEN_AI_FINISH_REASON_VALUE_ERROR = "error";
const GEN_AI_OUTPUT_TYPE_VALUE_TEXT = "text";
const GEN_AI_OUTPUT_TYPE_VALUE_JSON = "json";
const GEN_AI_TOOL_TYPE_VALUE_FUNCTION = "function";
/**
* GenAI operation duration for generic client operations.
*
* Per semantic conventions, this metric SHOULD NOT be reported for inference,
* embeddings, execute tool, invoke agent, or retrieval operations; use the
* operation-specific duration metric instead.
*/
const METRIC_GEN_AI_CLIENT_OPERATION_DURATION = "gen_ai.client.operation.duration";
const METRIC_GEN_AI_CLIENT_INFERENCE_DURATION = "gen_ai.client.inference.duration";
const METRIC_GEN_AI_CLIENT_EMBEDDINGS_DURATION = "gen_ai.client.embeddings.duration";
const METRIC_GEN_AI_CLIENT_INFERENCE_OPERATION_OUTPUT_TOKENS = "gen_ai.client.inference.operation.output_tokens";
const METRIC_GEN_AI_CLIENT_INFERENCE_OPERATION_INPUT_TOKENS = "gen_ai.client.inference.operation.input_tokens";
const METRIC_GEN_AI_CLIENT_EMBEDDINGS_OPERATION_INPUT_TOKENS = "gen_ai.client.embeddings.operation.input_tokens";
const METRIC_GEN_AI_CLIENT_INFERENCE_USAGE_INPUT_TOKENS = "gen_ai.client.inference.usage.input_tokens";
const METRIC_GEN_AI_CLIENT_INFERENCE_USAGE_OUTPUT_TOKENS = "gen_ai.client.inference.usage.output_tokens";
const METRIC_GEN_AI_CLIENT_INFERENCE_USAGE_CACHE_READ_INPUT_TOKENS = "gen_ai.client.inference.usage.cache_read.input_tokens";
const METRIC_GEN_AI_CLIENT_INFERENCE_USAGE_CACHE_WRITE_INPUT_TOKENS = "gen_ai.client.inference.usage.cache_write.input_tokens";
const METRIC_GEN_AI_CLIENT_INFERENCE_USAGE_REASONING_OUTPUT_TOKENS = "gen_ai.client.inference.usage.reasoning.output_tokens";
const METRIC_GEN_AI_CLIENT_INFERENCE_TIME_TO_FIRST_CHUNK = "gen_ai.client.inference.time_to_first_chunk";
const METRIC_GEN_AI_CLIENT_INFERENCE_TIME_PER_OUTPUT_CHUNK = "gen_ai.client.inference.time_per_output_chunk";
const METRIC_GEN_AI_INVOKE_AGENT_DURATION = "gen_ai.invoke_agent.duration";
const METRIC_GEN_AI_INVOKE_AGENT_INFERENCE_CALLS = "gen_ai.invoke_agent.inference_calls";
const METRIC_GEN_AI_INVOKE_AGENT_TOOL_CALLS = "gen_ai.invoke_agent.tool_calls";
const METRIC_GEN_AI_CLIENT_INVOKE_AGENT_DURATION = "gen_ai.client.invoke_agent.duration";
const METRIC_GEN_AI_EXECUTE_TOOL_DURATION = "gen_ai.execute_tool.duration";
exports.ATTR_GEN_AI_AGENT_DESCRIPTION = ATTR_GEN_AI_AGENT_DESCRIPTION;
exports.ATTR_GEN_AI_AGENT_ID = ATTR_GEN_AI_AGENT_ID;
exports.ATTR_GEN_AI_AGENT_NAME = ATTR_GEN_AI_AGENT_NAME;
exports.ATTR_GEN_AI_AGENT_VERSION = ATTR_GEN_AI_AGENT_VERSION;
exports.ATTR_GEN_AI_CONVERSATION_COMPACTED = ATTR_GEN_AI_CONVERSATION_COMPACTED;
exports.ATTR_GEN_AI_CONVERSATION_ID = ATTR_GEN_AI_CONVERSATION_ID;
exports.ATTR_GEN_AI_DATA_SOURCE_ID = ATTR_GEN_AI_DATA_SOURCE_ID;
exports.ATTR_GEN_AI_EMBEDDINGS_DIMENSION_COUNT = ATTR_GEN_AI_EMBEDDINGS_DIMENSION_COUNT;
exports.ATTR_GEN_AI_INPUT_MESSAGES = ATTR_GEN_AI_INPUT_MESSAGES;
exports.ATTR_GEN_AI_OPERATION_NAME = ATTR_GEN_AI_OPERATION_NAME;
exports.ATTR_GEN_AI_OUTPUT_MESSAGES = ATTR_GEN_AI_OUTPUT_MESSAGES;
exports.ATTR_GEN_AI_OUTPUT_TYPE = ATTR_GEN_AI_OUTPUT_TYPE;
exports.ATTR_GEN_AI_PROVIDER_NAME = ATTR_GEN_AI_PROVIDER_NAME;
exports.ATTR_GEN_AI_REQUEST_CHOICE_COUNT = ATTR_GEN_AI_REQUEST_CHOICE_COUNT;
exports.ATTR_GEN_AI_REQUEST_ENCODING_FORMATS = ATTR_GEN_AI_REQUEST_ENCODING_FORMATS;
exports.ATTR_GEN_AI_REQUEST_FREQUENCY_PENALTY = ATTR_GEN_AI_REQUEST_FREQUENCY_PENALTY;
exports.ATTR_GEN_AI_REQUEST_MAX_TOKENS = ATTR_GEN_AI_REQUEST_MAX_TOKENS;
exports.ATTR_GEN_AI_REQUEST_MODEL = ATTR_GEN_AI_REQUEST_MODEL;
exports.ATTR_GEN_AI_REQUEST_PRESENCE_PENALTY = ATTR_GEN_AI_REQUEST_PRESENCE_PENALTY;
exports.ATTR_GEN_AI_REQUEST_PREVIOUS_RESPONSE_ID = ATTR_GEN_AI_REQUEST_PREVIOUS_RESPONSE_ID;
exports.ATTR_GEN_AI_REQUEST_REASONING_LEVEL = ATTR_GEN_AI_REQUEST_REASONING_LEVEL;
exports.ATTR_GEN_AI_REQUEST_SEED = ATTR_GEN_AI_REQUEST_SEED;
exports.ATTR_GEN_AI_REQUEST_STOP_SEQUENCES = ATTR_GEN_AI_REQUEST_STOP_SEQUENCES;
exports.ATTR_GEN_AI_REQUEST_STREAM = ATTR_GEN_AI_REQUEST_STREAM;
exports.ATTR_GEN_AI_REQUEST_TEMPERATURE = ATTR_GEN_AI_REQUEST_TEMPERATURE;
exports.ATTR_GEN_AI_REQUEST_TOP_K = ATTR_GEN_AI_REQUEST_TOP_K;
exports.ATTR_GEN_AI_REQUEST_TOP_P = ATTR_GEN_AI_REQUEST_TOP_P;
exports.ATTR_GEN_AI_RESPONSE_FINISH_REASONS = ATTR_GEN_AI_RESPONSE_FINISH_REASONS;
exports.ATTR_GEN_AI_RESPONSE_ID = ATTR_GEN_AI_RESPONSE_ID;
exports.ATTR_GEN_AI_RESPONSE_MODEL = ATTR_GEN_AI_RESPONSE_MODEL;
exports.ATTR_GEN_AI_RESPONSE_STATUS = ATTR_GEN_AI_RESPONSE_STATUS;
exports.ATTR_GEN_AI_RESPONSE_TIME_TO_FIRST_CHUNK = ATTR_GEN_AI_RESPONSE_TIME_TO_FIRST_CHUNK;
exports.ATTR_GEN_AI_SYSTEM_INSTRUCTIONS = ATTR_GEN_AI_SYSTEM_INSTRUCTIONS;
exports.ATTR_GEN_AI_TOKEN_MODALITY = ATTR_GEN_AI_TOKEN_MODALITY;
exports.ATTR_GEN_AI_TOOL_CALL_ARGUMENTS = ATTR_GEN_AI_TOOL_CALL_ARGUMENTS;
exports.ATTR_GEN_AI_TOOL_CALL_ID = ATTR_GEN_AI_TOOL_CALL_ID;
exports.ATTR_GEN_AI_TOOL_CALL_RESULT = ATTR_GEN_AI_TOOL_CALL_RESULT;
exports.ATTR_GEN_AI_TOOL_DEFINITIONS = ATTR_GEN_AI_TOOL_DEFINITIONS;
exports.ATTR_GEN_AI_TOOL_DESCRIPTION = ATTR_GEN_AI_TOOL_DESCRIPTION;
exports.ATTR_GEN_AI_TOOL_NAME = ATTR_GEN_AI_TOOL_NAME;
exports.ATTR_GEN_AI_TOOL_TYPE = ATTR_GEN_AI_TOOL_TYPE;
exports.ATTR_GEN_AI_USAGE_AUDIO_CACHE_READ_INPUT_TOKENS = ATTR_GEN_AI_USAGE_AUDIO_CACHE_READ_INPUT_TOKENS;
exports.ATTR_GEN_AI_USAGE_AUDIO_INPUT_TOKENS = ATTR_GEN_AI_USAGE_AUDIO_INPUT_TOKENS;
exports.ATTR_GEN_AI_USAGE_AUDIO_OUTPUT_TOKENS = ATTR_GEN_AI_USAGE_AUDIO_OUTPUT_TOKENS;
exports.ATTR_GEN_AI_USAGE_CACHE_READ_INPUT_TOKENS = ATTR_GEN_AI_USAGE_CACHE_READ_INPUT_TOKENS;
exports.ATTR_GEN_AI_USAGE_CACHE_WRITE_INPUT_TOKENS = ATTR_GEN_AI_USAGE_CACHE_WRITE_INPUT_TOKENS;
exports.ATTR_GEN_AI_USAGE_IMAGE_CACHE_READ_INPUT_TOKENS = ATTR_GEN_AI_USAGE_IMAGE_CACHE_READ_INPUT_TOKENS;
exports.ATTR_GEN_AI_USAGE_IMAGE_INPUT_TOKENS = ATTR_GEN_AI_USAGE_IMAGE_INPUT_TOKENS;
exports.ATTR_GEN_AI_USAGE_IMAGE_OUTPUT_TOKENS = ATTR_GEN_AI_USAGE_IMAGE_OUTPUT_TOKENS;
exports.ATTR_GEN_AI_USAGE_INPUT_TOKENS = ATTR_GEN_AI_USAGE_INPUT_TOKENS;
exports.ATTR_GEN_AI_USAGE_OUTPUT_TOKENS = ATTR_GEN_AI_USAGE_OUTPUT_TOKENS;
exports.ATTR_GEN_AI_USAGE_REASONING_OUTPUT_TOKENS = ATTR_GEN_AI_USAGE_REASONING_OUTPUT_TOKENS;
exports.ATTR_GEN_AI_USAGE_TEXT_CACHE_READ_INPUT_TOKENS = ATTR_GEN_AI_USAGE_TEXT_CACHE_READ_INPUT_TOKENS;
exports.ATTR_GEN_AI_USAGE_TEXT_INPUT_TOKENS = ATTR_GEN_AI_USAGE_TEXT_INPUT_TOKENS;
exports.ATTR_GEN_AI_USAGE_TEXT_OUTPUT_TOKENS = ATTR_GEN_AI_USAGE_TEXT_OUTPUT_TOKENS;
exports.GEN_AI_FINISH_REASON_VALUE_COMPACTION = GEN_AI_FINISH_REASON_VALUE_COMPACTION;
exports.GEN_AI_FINISH_REASON_VALUE_CONTENT_FILTER = GEN_AI_FINISH_REASON_VALUE_CONTENT_FILTER;
exports.GEN_AI_FINISH_REASON_VALUE_ERROR = GEN_AI_FINISH_REASON_VALUE_ERROR;
exports.GEN_AI_FINISH_REASON_VALUE_LENGTH = GEN_AI_FINISH_REASON_VALUE_LENGTH;
exports.GEN_AI_FINISH_REASON_VALUE_STOP = GEN_AI_FINISH_REASON_VALUE_STOP;
exports.GEN_AI_FINISH_REASON_VALUE_TOOL_CALL = GEN_AI_FINISH_REASON_VALUE_TOOL_CALL;
exports.GEN_AI_OPERATION_NAME_VALUE_CHAT = GEN_AI_OPERATION_NAME_VALUE_CHAT;
exports.GEN_AI_OPERATION_NAME_VALUE_EMBEDDINGS = GEN_AI_OPERATION_NAME_VALUE_EMBEDDINGS;
exports.GEN_AI_OPERATION_NAME_VALUE_EXECUTE_TOOL = GEN_AI_OPERATION_NAME_VALUE_EXECUTE_TOOL;
exports.GEN_AI_OPERATION_NAME_VALUE_INVOKE_AGENT = GEN_AI_OPERATION_NAME_VALUE_INVOKE_AGENT;
exports.GEN_AI_OPERATION_NAME_VALUE_INVOKE_WORKFLOW = GEN_AI_OPERATION_NAME_VALUE_INVOKE_WORKFLOW;
exports.GEN_AI_OUTPUT_TYPE_VALUE_JSON = GEN_AI_OUTPUT_TYPE_VALUE_JSON;
exports.GEN_AI_OUTPUT_TYPE_VALUE_TEXT = GEN_AI_OUTPUT_TYPE_VALUE_TEXT;
exports.GEN_AI_PROVIDER_NAME_VALUE_ANTHROPIC = GEN_AI_PROVIDER_NAME_VALUE_ANTHROPIC;
exports.GEN_AI_PROVIDER_NAME_VALUE_AWS_BEDROCK = GEN_AI_PROVIDER_NAME_VALUE_AWS_BEDROCK;
exports.GEN_AI_PROVIDER_NAME_VALUE_AZURE_AI_INFERENCE = GEN_AI_PROVIDER_NAME_VALUE_AZURE_AI_INFERENCE;
exports.GEN_AI_PROVIDER_NAME_VALUE_AZURE_AI_OPENAI = GEN_AI_PROVIDER_NAME_VALUE_AZURE_AI_OPENAI;
exports.GEN_AI_PROVIDER_NAME_VALUE_COHERE = GEN_AI_PROVIDER_NAME_VALUE_COHERE;
exports.GEN_AI_PROVIDER_NAME_VALUE_DEEPSEEK = GEN_AI_PROVIDER_NAME_VALUE_DEEPSEEK;
exports.GEN_AI_PROVIDER_NAME_VALUE_GCP_GEMINI = GEN_AI_PROVIDER_NAME_VALUE_GCP_GEMINI;
exports.GEN_AI_PROVIDER_NAME_VALUE_GCP_GEN_AI = GEN_AI_PROVIDER_NAME_VALUE_GCP_GEN_AI;
exports.GEN_AI_PROVIDER_NAME_VALUE_GCP_VERTEX_AI = GEN_AI_PROVIDER_NAME_VALUE_GCP_VERTEX_AI;
exports.GEN_AI_PROVIDER_NAME_VALUE_GROQ = GEN_AI_PROVIDER_NAME_VALUE_GROQ;
exports.GEN_AI_PROVIDER_NAME_VALUE_IBM_WATSONX_AI = GEN_AI_PROVIDER_NAME_VALUE_IBM_WATSONX_AI;
exports.GEN_AI_PROVIDER_NAME_VALUE_MISTRAL = GEN_AI_PROVIDER_NAME_VALUE_MISTRAL;
exports.GEN_AI_PROVIDER_NAME_VALUE_MOONSHOT_AI = GEN_AI_PROVIDER_NAME_VALUE_MOONSHOT_AI;
exports.GEN_AI_PROVIDER_NAME_VALUE_OLLAMA = GEN_AI_PROVIDER_NAME_VALUE_OLLAMA;
exports.GEN_AI_PROVIDER_NAME_VALUE_OPENAI = GEN_AI_PROVIDER_NAME_VALUE_OPENAI;
exports.GEN_AI_PROVIDER_NAME_VALUE_PERPLEXITY = GEN_AI_PROVIDER_NAME_VALUE_PERPLEXITY;
exports.GEN_AI_PROVIDER_NAME_VALUE_X_AI = GEN_AI_PROVIDER_NAME_VALUE_X_AI;
exports.GEN_AI_SCHEMA_URL = GEN_AI_SCHEMA_URL;
exports.GEN_AI_TOKEN_MODALITY_VALUE_AUDIO = GEN_AI_TOKEN_MODALITY_VALUE_AUDIO;
exports.GEN_AI_TOKEN_MODALITY_VALUE_IMAGE = GEN_AI_TOKEN_MODALITY_VALUE_IMAGE;
exports.GEN_AI_TOKEN_MODALITY_VALUE_TEXT = GEN_AI_TOKEN_MODALITY_VALUE_TEXT;
exports.GEN_AI_TOKEN_MODALITY_VALUE_UNKNOWN = GEN_AI_TOKEN_MODALITY_VALUE_UNKNOWN;
exports.GEN_AI_TOOL_TYPE_VALUE_FUNCTION = GEN_AI_TOOL_TYPE_VALUE_FUNCTION;
exports.METRIC_GEN_AI_CLIENT_EMBEDDINGS_DURATION = METRIC_GEN_AI_CLIENT_EMBEDDINGS_DURATION;
exports.METRIC_GEN_AI_CLIENT_EMBEDDINGS_OPERATION_INPUT_TOKENS = METRIC_GEN_AI_CLIENT_EMBEDDINGS_OPERATION_INPUT_TOKENS;
exports.METRIC_GEN_AI_CLIENT_INFERENCE_DURATION = METRIC_GEN_AI_CLIENT_INFERENCE_DURATION;
exports.METRIC_GEN_AI_CLIENT_INFERENCE_OPERATION_INPUT_TOKENS = METRIC_GEN_AI_CLIENT_INFERENCE_OPERATION_INPUT_TOKENS;
exports.METRIC_GEN_AI_CLIENT_INFERENCE_OPERATION_OUTPUT_TOKENS = METRIC_GEN_AI_CLIENT_INFERENCE_OPERATION_OUTPUT_TOKENS;
exports.METRIC_GEN_AI_CLIENT_INFERENCE_TIME_PER_OUTPUT_CHUNK = METRIC_GEN_AI_CLIENT_INFERENCE_TIME_PER_OUTPUT_CHUNK;
exports.METRIC_GEN_AI_CLIENT_INFERENCE_TIME_TO_FIRST_CHUNK = METRIC_GEN_AI_CLIENT_INFERENCE_TIME_TO_FIRST_CHUNK;
exports.METRIC_GEN_AI_CLIENT_INFERENCE_USAGE_CACHE_READ_INPUT_TOKENS = METRIC_GEN_AI_CLIENT_INFERENCE_USAGE_CACHE_READ_INPUT_TOKENS;
exports.METRIC_GEN_AI_CLIENT_INFERENCE_USAGE_CACHE_WRITE_INPUT_TOKENS = METRIC_GEN_AI_CLIENT_INFERENCE_USAGE_CACHE_WRITE_INPUT_TOKENS;
exports.METRIC_GEN_AI_CLIENT_INFERENCE_USAGE_INPUT_TOKENS = METRIC_GEN_AI_CLIENT_INFERENCE_USAGE_INPUT_TOKENS;
exports.METRIC_GEN_AI_CLIENT_INFERENCE_USAGE_OUTPUT_TOKENS = METRIC_GEN_AI_CLIENT_INFERENCE_USAGE_OUTPUT_TOKENS;
exports.METRIC_GEN_AI_CLIENT_INFERENCE_USAGE_REASONING_OUTPUT_TOKENS = METRIC_GEN_AI_CLIENT_INFERENCE_USAGE_REASONING_OUTPUT_TOKENS;
exports.METRIC_GEN_AI_CLIENT_INVOKE_AGENT_DURATION = METRIC_GEN_AI_CLIENT_INVOKE_AGENT_DURATION;
exports.METRIC_GEN_AI_CLIENT_OPERATION_DURATION = METRIC_GEN_AI_CLIENT_OPERATION_DURATION;
exports.METRIC_GEN_AI_EXECUTE_TOOL_DURATION = METRIC_GEN_AI_EXECUTE_TOOL_DURATION;
exports.METRIC_GEN_AI_INVOKE_AGENT_DURATION = METRIC_GEN_AI_INVOKE_AGENT_DURATION;
exports.METRIC_GEN_AI_INVOKE_AGENT_INFERENCE_CALLS = METRIC_GEN_AI_INVOKE_AGENT_INFERENCE_CALLS;
exports.METRIC_GEN_AI_INVOKE_AGENT_TOOL_CALLS = METRIC_GEN_AI_INVOKE_AGENT_TOOL_CALLS;

//# sourceMappingURL=semconv.cjs.map