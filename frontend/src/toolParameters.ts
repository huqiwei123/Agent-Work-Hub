type Field = {
  type: string
  description?: string
  minLength?: number
  maxLength?: number
  pattern?: string
  enum?: string[]
  minItems?: number
  items?: ParametersSchema
}
type ParametersSchema = { properties: Record<string, Field>; required?: string[] }

export function parameters(schema: ParametersSchema) {
  const rows: { name: string; field: Field; required: boolean }[] = []
  function visit(schema: ParametersSchema, prefix = '') {
    for (const [key, field] of Object.entries(schema.properties)) {
      const name = prefix + key
      rows.push({ name, field, required: schema.required?.includes(key) ?? false })
      if (field.items) visit(field.items, name + '[].')
    }
  }
  visit(schema)
  return rows
}
