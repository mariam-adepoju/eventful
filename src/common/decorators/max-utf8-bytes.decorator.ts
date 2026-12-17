import { registerDecorator, type ValidationOptions } from 'class-validator';

export function MaxUtf8Bytes(
  maxBytes: number,
  validationOptions?: ValidationOptions,
): PropertyDecorator {
  return (target, propertyKey) => {
    registerDecorator({
      name: 'maxUtf8Bytes',
      target: target.constructor,
      propertyName: String(propertyKey),
      constraints: [maxBytes],
      options: validationOptions,
      validator: {
        validate(value: unknown, args) {
          const limit = args?.constraints[0];
          return (
            typeof value === 'string' &&
            typeof limit === 'number' &&
            Buffer.byteLength(value, 'utf8') <= limit
          );
        },
        defaultMessage(args) {
          const limit = args?.constraints[0] ?? maxBytes;
          return `${args?.property ?? 'value'} must be at most ${limit} UTF-8 bytes`;
        },
      },
    });
  };
}
