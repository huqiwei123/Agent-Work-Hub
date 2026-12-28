// Local packages only have the public SDK, even when built from the official editor.
export const localEdition = import.meta.env.MODE === 'notebook-local'
