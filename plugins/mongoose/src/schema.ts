import { listAllowedValues, type EnumValue, type Enums } from './enums.js';
import type { BsonType, Collection, CollectionField, CollectionIndex } from '@genara-io/model';

/** Class names of the collections one connection holds, so an ObjectId reference can name its model. */
export type ModelNames = Map<string, string>;

// "order_items" / "order-db" → "OrderItems" / "OrderDb": splits on "_" and "-", capitalises each part.
export const pascal = (name: string): string =>
  name
    .split(/[-_]/)
    .filter(Boolean)
    .map((part) => part[0]!.toUpperCase() + part.slice(1))
    .join('');

type Rendered = { classes: string[]; usesTypes: boolean };
type Prop = { options: string[]; tsType: string };

const SCALARS: Record<Exclude<BsonType, 'object' | 'array'>, { type: string; ts: string }> = {
  string: { type: 'String', ts: 'string' },
  number: { type: 'Number', ts: 'number' },
  decimal: { type: 'SchemaTypes.Decimal128', ts: 'Types.Decimal128' },
  boolean: { type: 'Boolean', ts: 'boolean' },
  date: { type: 'Date', ts: 'Date' },
  objectId: { type: 'SchemaTypes.ObjectId', ts: 'Types.ObjectId' },
  uuid: { type: 'SchemaTypes.UUID', ts: 'string' },
  binary: { type: 'Buffer', ts: 'Buffer' },
  map: { type: 'Map, of: SchemaTypes.Mixed', ts: 'Map<string, unknown>' },
};

function defaultOf(field: CollectionField): string | null {
  const value = field.default;
  if (value === undefined) return null;
  if (field.type === 'string') return JSON.stringify(value);
  if (field.type === 'number' && Number.isFinite(Number(value))) return String(Number(value));
  if (field.type === 'boolean' && (value === 'true' || value === 'false')) return value;
  return null;
}

function referenceOf(field: CollectionField, models: ModelNames): string | null {
  if (field.reference?.kind !== 'collection') return null;
  const model = models.get(field.reference.targetId);
  return model ? `ref: '${model}'` : null;
}

// An object without nested fields stays Mixed: any shape is accepted.
function valueType(type: BsonType, field: CollectionField, nested: string | null): { type: string; ts: string } {
  if (type === 'object') return nested ? { type: `${nested}Schema`, ts: nested } : { type: 'SchemaTypes.Mixed', ts: 'Record<string, unknown>' };
  if (type === 'array') return { type: '[String]', ts: 'string[]' };
  return SCALARS[type];
}

// An enum reference wins over the plain enum list; Mongoose checks `enum` on String and on Number alike.
const enumOption = (allowed: EnumValue[] | undefined): string | null => (allowed?.length ? `enum: ${JSON.stringify(allowed)}` : null);
const enumOf = (field: CollectionField, enums: Enums): string | null => enumOption(listAllowedValues(field, enums) ?? field.enum);

function propOf(field: CollectionField, models: ModelNames, nested: string | null, enums: Enums): Prop {
  const reference = referenceOf(field, models);
  if (field.type === 'array') {
    const item = valueType(field.items ?? 'string', field, nested);
    // A list takes its enum from a reference only, and checks each item.
    const itemEnum = enumOption(listAllowedValues(field, enums));
    const itemOptions = [...(reference ? [reference] : []), ...(itemEnum ? [itemEnum] : [])];
    const type = itemOptions.length > 0 ? `[{ type: ${item.type}, ${itemOptions.join(', ')} }]` : `[${item.type}]`;
    return { options: [`type: ${type}`], tsType: `${item.ts}[]` };
  }
  const value = valueType(field.type, field, nested);
  const defaultValue = defaultOf(field);
  return {
    tsType: value.ts,
    options: [
      `type: ${value.type}`,
      ...(field.optional ? [] : ['required: true']),
      ...(reference ? [reference] : []),
      ...(enumOf(field, enums) ? [enumOf(field, enums)!] : []),
      ...(defaultValue !== null ? [`default: ${defaultValue}`] : []),
      ...(field.unique ? ['unique: true'] : []),
      ...(field.type === 'string' && field.max ? [`maxlength: ${field.max}`] : []),
    ],
  };
}

const hasNested = (field: CollectionField): boolean => (field.type === 'object' || (field.type === 'array' && field.items === 'object')) && !!field.fields?.length;

/** One class per object level, children first so every class is declared before it is used. */
function renderClass(className: string, fields: CollectionField[], decorator: string, models: ModelNames, enums: Enums): Rendered {
  const classes: string[] = [];
  let usesTypes = false;
  const members = fields.map((field) => {
    let nested: string | null = null;
    if (hasNested(field)) {
      nested = `${className}${pascal(field.name)}`;
      const child = renderClass(nested, field.fields!, '@Schema({ _id: false })', models, enums);
      classes.push(...child.classes);
      usesTypes ||= child.usesTypes;
    }
    const prop = propOf(field, models, nested, enums);
    usesTypes ||= prop.tsType.includes('Types.');
    const mark = field.optional || field.type === 'array' ? '?' : '!';
    return `  @Prop({ ${prop.options.join(', ')} })\n  ${field.name}${mark}: ${prop.tsType};\n`;
  });
  classes.push(`${decorator}\nexport class ${className} {\n${members.join('\n')}}\n\nexport const ${className}Schema = SchemaFactory.createForClass(${className});\n`);
  return { classes, usesTypes };
}

function indexLine(className: string, index: CollectionIndex): string {
  const keys = Object.fromEntries(index.keys.map((key) => [key.field, index.kind === 'text' ? 'text' : key.direction]));
  const options = [
    `name: '${index.name}'`,
    ...(index.kind === 'unique' ? ['unique: true'] : []),
    ...(index.kind === 'ttl' && index.expireAfterSeconds ? [`expireAfterSeconds: ${index.expireAfterSeconds}`] : []),
  ];
  return `${className}Schema.index(${JSON.stringify(keys)}, { ${options.join(', ')} });\n`;
}

/** The whole schema file of one collection: nested classes, the collection class and its indexes. */
export function schemaFile(collection: Collection, models: ModelNames, enums: Enums = {}): string {
  const className = pascal(collection.name);
  const decorator = `@Schema({ collection: '${collection.name}'${collection.timestamps ? ', timestamps: true' : ''} })`;
  const rendered = renderClass(className, collection.fields, decorator, models, enums);
  const body = rendered.classes.join('\n');
  const mongoose = [...(body.includes('SchemaTypes.') ? ['SchemaTypes'] : []), ...(rendered.usesTypes ? ['Types'] : [])];
  const imports = [
    "import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';",
    ...(mongoose.length > 0 ? [`import { ${mongoose.join(', ')} } from 'mongoose';`] : []),
  ];
  const indexes = collection.indexes.map((index) => indexLine(className, index)).join('');
  return `${imports.join('\n')}\n\n${body}${indexes ? `\n${indexes}` : ''}`;
}

/** The module of one database: its connection and every collection as a model. */
export function moduleFile(database: string, collections: Collection[], envKey: string, connectionName: string | null): string {
  const className = `${pascal(database)}MongoModule`;
  const models = collections.map((collection) => pascal(collection.name));
  const imports = collections.map((collection) => `import { ${pascal(collection.name)}, ${pascal(collection.name)}Schema } from './${collection.name}.schema';`);
  const connection = connectionName ? `connectionName: '${connectionName}', ` : '';
  const feature = models.map((model) => `{ name: ${model}.name, schema: ${model}Schema }`).join(', ');
  return `import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
${imports.join('\n')}${imports.length > 0 ? '\n' : ''}
// autoIndex off: the database's own migrate step creates the indexes, not every service start.
@Module({
  imports: [
    MongooseModule.forRootAsync({ ${connection}useFactory: () => ({ uri: process.env.${envKey}, autoIndex: false }) }),
    MongooseModule.forFeature([${feature}]${connectionName ? `, '${connectionName}'` : ''}),
  ],
  exports: [MongooseModule],
})
export class ${className} {}
`;
}
