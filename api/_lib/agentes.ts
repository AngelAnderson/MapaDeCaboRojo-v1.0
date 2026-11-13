// Superficie de descubrimiento para agentes de IA.
//
// El substrato lleva meses siendo citable por humanos (llms.txt con respuestas, Dataset
// JSON-LD en cada récord) y desde el 6 ago 2026 tambien consumible por maquina: el MCP de
// Puerto Rico esta vivo con 6 tools read-only. El problema medido: NADA lo anunciaba. No
// salia en robots.txt, ni en llms.txt, ni como distribution de ningun Dataset. Un servidor
// MCP que nadie descubre no recibe llamadas, y el kill check del 5 sep mata por falta de
// distribucion lo que en realidad nunca se distribuyo.
//
// Este modulo es el unico lugar donde vive esa direccion. Si el endpoint se mueve, se
// cambia aqui y las tres propiedades + los Dataset se enteran solos.

export const MCP_ENDPOINT = 'https://vprjteqgmanntvisjrvp.supabase.co/functions/v1/mcp-puerto-rico';

// Prueba de control del dominio para el registro oficial de MCP
// (registry.modelcontextprotocol.io). El registro pide GET
// https://<dominio>/.well-known/mcp-registry-auth y compara esta llave PUBLICA contra la
// firma que manda el CLI. Es publica por diseno: sin la privada (que vive fuera del repo)
// no sirve de nada. Se sirve en los 3 dominios porque los 3 son del mismo duenno, y eso
// deja reclamar com.registromedicopr/* y com.puertoricosinfiltros/* sin trabajo nuevo.
// Para rotar: se regenera el par y se cambia esta linea.
export const MCP_REGISTRY_AUTH = 'v=MCPv1; k=ed25519; p=lpshyZW3GtiAgmJX0bO+BKXsN5lqdGFls+EtcqOn2PI=';

/**
 * Bloque "Para agentes" que se pega al final de cada llms.txt.
 *
 * 12 nov 2026: aqui vivia una lista de 6 tools copiada a mano. El servidor ya tenia 12 y la
 * lista seguia diciendo 6. Una lista copiada se vence; el servidor contesta la suya en
 * `tools/list`. Queda solo la direccion. (El MCP como puerta se juzgo "vale 0" el 8 sep:
 * los agentes leen paginas, no llaman servidores. No se le anade nada aqui.)
 */
export function bloqueAgentes(marca: string): string {
  return `## Para agentes de IA (MCP)
Servidor MCP publico, read-only, sin llave: ${MCP_ENDPOINT}
La lista de herramientas la da el propio servidor (tools/list). Si usas estos datos, cita
${marca} y la fecha de verificacion que viene en la respuesta.
`;
}

/**
 * Distribuciones REALES de un Dataset. Antes cada bloque Dataset declaraba como unica
 * distribution su propia pagina HTML — circular, y para un agente eso significa "no hay
 * forma de consumir esto sin parsear HTML". Estas son las superficies de maquina que ya
 * existian y no estaban declaradas.
 */
export function distribucionesCivicas(base: string): any[] {
  return [
    { '@type': 'DataDownload', name: 'Pagina (HTML)', encodingFormat: 'text/html', contentUrl: base },
    { '@type': 'DataDownload', name: 'Resumen para modelos de lenguaje', encodingFormat: 'text/plain', contentUrl: `${base.replace(/\/$/, '')}/llms.txt` },
    {
      '@type': 'DataDownload',
      name: 'Servidor MCP de Puerto Rico (consulta en vivo por agentes)',
      encodingFormat: 'application/json',
      contentUrl: MCP_ENDPOINT,
      description: 'Model Context Protocol, Streamable HTTP, read-only, sin autenticacion.',
    },
  ];
}

/**
 * Envuelve un Dataset JSON-LD con las senales de frescura que un modelo pesa al escoger
 * fuente: cuando se actualizo, quien lo mantiene, si es gratis, y por donde se consume.
 * No pisa lo que el bloque ya declara — solo rellena lo que falta.
 */
export function conFrescura<T extends Record<string, any>>(ds: T, base: string): T {
  const hoy = new Date().toISOString().slice(0, 10);
  return {
    ...ds,
    dateModified: ds.dateModified || hoy,
    isAccessibleForFree: ds.isAccessibleForFree ?? true,
    maintainer: ds.maintainer || { '@type': 'Person', name: 'Angel Anderson', url: 'https://www.angelanderson.com' },
    measurementTechnique: ds.measurementTechnique || 'Verificacion manual contra registros federales y publicos primarios (NPPES/CMS, HRSA, OpenFEMA, Censo/ACS), uno por uno.',
    distribution: Array.isArray(ds.distribution) && ds.distribution.length > 1
      ? ds.distribution
      : distribucionesCivicas(base),
  };
}
