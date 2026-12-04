import Ajv from 'ajv';
import type { JsonObject, JsonValue } from './types';

const ajv = new Ajv({ allErrors: true, strict: false });

function isPlainObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function buildSchemaFromConfig(template: JsonValue): Record<string, unknown> {
  if (template === null) return {};
  if (isPlainObject(template)) {
    const properties: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(template)) {
      properties[key] = buildSchemaFromConfig(val);
    }
    // Missing keys are allowed (filled from default_config() on import); unknown keys are not.
    return {
      type: 'object',
      properties,
      additionalProperties: false,
    };
  }
  if (Array.isArray(template)) {
    return { type: 'array' };
  }
  if (typeof template === 'number') {
    return { type: 'number' };
  }
  if (typeof template === 'boolean') {
    return { type: 'boolean' };
  }
  return { type: 'string' };
}

export interface ValidationResult {
  valid: boolean;
  errors: string[];
}

export function validateConfigAgainstDefault(
  candidate: unknown,
  defaultConfig: JsonObject,
): ValidationResult {
  const schema = buildSchemaFromConfig(defaultConfig);
  const validate = ajv.compile(schema);
  const valid = Boolean(validate(candidate));
  if (valid) {
    return { valid: true, errors: [] };
  }
  const errors = (validate.errors ?? []).map((err) => {
    const path = err.instancePath ? err.instancePath.replace(/^\//, '').replace(/\//g, '.') : '(root)';
    return `${path}: ${err.message ?? 'invalid value'}`;
  });
  return { valid: false, errors };
}
