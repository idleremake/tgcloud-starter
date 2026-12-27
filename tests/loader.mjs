const mockUrl = new URL('./mock-sdk.js', import.meta.url).href;

export async function resolve(specifier, context, nextResolve) {
  if (specifier === 'sdk' || specifier.startsWith('sdk/')) {
    return { shortCircuit: true, url: mockUrl };
  }
  return nextResolve(specifier, context);
}
