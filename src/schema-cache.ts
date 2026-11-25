/**
 * Cache Standard Schema JSON conversion per schema object, direction and target.
 * Profiling attributed ~53% of active server CPU to repeated schema conversion.
 * Run/verify: npm run build && node --test tests/schema-cache.test.mjs
 * Zod 4.6's prototype getter memoizes ~standard on first access to the instance.
 * A proxy reads other properties with the original schema as receiver, preserving
 * zod's lazy parse/safeParse bindings. Validation uses the original metadata.
 * Return clones: freezing is cheaper but throws if an SDK mutates nested fields;
 * the safety/timing test compares both strategies on the achievement schema.
 */
type JsonSchemaOptions = { readonly target: string; readonly libraryOptions?: Record<string, unknown> | undefined };
type JsonSchemaConverter = (options: JsonSchemaOptions) => Record<string, unknown>;
type ConvertibleSchema = {
  readonly "~standard": {
    readonly validate: (value: unknown) => unknown;
    readonly jsonSchema: { readonly input: JsonSchemaConverter; readonly output: JsonSchemaConverter };
  };
};

const wrappers = new WeakMap<object, object>();

function cachedConverter(convert: JsonSchemaConverter): JsonSchemaConverter {
  const results = new Map<string, Record<string, unknown>>();
  return options => {
    // Vendor options can change conversion independently of the target. The SDK
    // supplies only target; preserve arbitrary vendor behavior without caching it.
    if (options.libraryOptions !== undefined) return convert(options);
    let result = results.get(options.target);
    if (result === undefined) {
      result = convert(options);
      results.set(options.target, result);
    }
    return structuredClone(result);
  };
}

/** Wrap module constants once; repeated wrapping returns the same wrapper. */
export function withCachedJsonSchema<T extends ConvertibleSchema>(schema: T): T {
  const existing = wrappers.get(schema);
  if (existing) return existing as T;
  const standard = schema["~standard"];
  const converters = standard.jsonSchema;
  const cachedStandard = { ...standard, validate: standard.validate.bind(standard), jsonSchema: {
    input: cachedConverter(converters.input.bind(converters)),
    output: cachedConverter(converters.output.bind(converters)),
  } };
  const wrapped = new Proxy(schema, {
    get: (original, property) => property === "~standard" ? cachedStandard : Reflect.get(original, property, original),
  });
  wrappers.set(schema, wrapped);
  wrappers.set(wrapped, wrapped);
  return wrapped;
}
