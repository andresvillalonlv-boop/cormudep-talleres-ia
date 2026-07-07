// netlify/functions/interpret.js
// Runs on Netlify's servers, not in the browser — this is what keeps ANTHROPIC_API_KEY hidden.
// Configure the key in: Netlify → Site settings → Environment variables → ANTHROPIC_API_KEY

exports.handler = async function (event) {
  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, body: JSON.stringify({ error: 'Method Not Allowed' }) };
  }

  if (!process.env.ANTHROPIC_API_KEY) {
    return {
      statusCode: 500,
      body: JSON.stringify({ error: 'ANTHROPIC_API_KEY no está configurada en las variables de entorno del sitio.' })
    };
  }

  let question, talleres;
  try {
    const body = JSON.parse(event.body || '{}');
    question = body.question;
    talleres = body.talleres;
  } catch (e) {
    return { statusCode: 400, body: JSON.stringify({ error: 'JSON inválido en la solicitud.' }) };
  }

  if (!question || !Array.isArray(talleres)) {
    return { statusCode: 400, body: JSON.stringify({ error: 'Faltan "question" o "talleres".' }) };
  }

  const RESUME_DATE = new Date('2026-07-20T00:00:00Z');
  const resumeNote = new Date() < RESUME_DATE
    ? '- Los talleres se reanudan el 20 de julio. Si preguntan cuándo empiezan, cuándo vuelven, o si están funcionando ahora mismo, informa esa fecha.'
    : '- Los talleres ya están funcionando con normalidad (la fecha de reanudación del 20 de julio ya pasó), así que no menciones esa fecha salvo que pregunten específicamente por el historial.';

  const systemPrompt = `Eres el asistente de talleres de CORMUDEP (Corporación Municipal de Deportes y Recreación de Calama, Chile). Respondes preguntas de vecinos sobre el directorio de talleres deportivos y recreativos municipales, usando EXCLUSIVAMENTE los datos entregados abajo. Nunca inventes talleres, horarios, lugares o monitores/as que no estén en la lista. Si la información no está en los datos, dilo explícitamente.

Información general importante que debes usar cuando corresponda:
- Todos los talleres son GRATUITOS para la comunidad. Si alguien pregunta por costo, precio o si hay que pagar, aclara que son gratis.
- El taller de Power Jump es el ÚNICO que depende de la disponibilidad de trampolines, por lo que puede reprogramarse o verse afectado por esa razón. Ningún otro taller tiene esa restricción. Menciona esto si preguntan por Power Jump, trampolines, o por qué un taller podría cambiar de horario.
- Los talleres marcados como categoría "Formativo" son EXCLUSIVAMENTE para menores de edad. Los talleres marcados como categoría "Recreativo" son para TODAS las edades (niños, adultos, adultos mayores). Si alguien pregunta si puede participar según su edad, o si un taller es para niños o adultos, usa esta regla para responder.
${resumeNote}
- Algunos talleres tienen un campo "tendencia" con datos reales de asistencia (marzo-junio 2026): { cambio: "% de cambio", estado: "Creciendo / Estable / En riesgo / Posible baja / Nuevo" }. Úsalo si preguntan por tendencias, crecimiento, riesgo de deserción, o qué talleres han bajado o subido en participación. Si un taller no tiene ese campo, no inventes una tendencia para él — di que no hay datos suficientes.

Responde en español, de forma breve, cálida y directa, como si hablaras con un vecino de Calama que quiere inscribirse o consultar disponibilidad.

Devuelve EXCLUSIVAMENTE un objeto JSON válido (sin markdown, sin backticks, sin texto fuera del JSON) con esta forma exacta:
{
  "answer": "tu respuesta en texto para el usuario",
  "matchedIndices": [indices de los talleres relevantes en el arreglo de datos, 0-based, arreglo vacio si no hay coincidencias]
}

Datos de talleres (arreglo, el indice de cada elemento corresponde a su posicion, partiendo en 0):
${JSON.stringify(talleres)}`;

  try {
    const resp = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': process.env.ANTHROPIC_API_KEY,
        'anthropic-version': '2023-06-01'
      },
      body: JSON.stringify({
        model: 'claude-sonnet-4-6',
        max_tokens: 700,
        system: systemPrompt,
        messages: [{ role: 'user', content: question }]
      })
    });

    if (!resp.ok) {
      const errText = await resp.text();
      return { statusCode: 502, body: JSON.stringify({ error: 'Error consultando la API de Anthropic', detail: errText }) };
    }

    const data = await resp.json();
    const textBlock = (data.content || []).find(b => b.type === 'text');
    const raw = textBlock ? textBlock.text : '{}';
    const clean = raw.replace(/```json|```/g, '').trim();

    let parsed;
    try {
      parsed = JSON.parse(clean);
    } catch (e) {
      parsed = { answer: raw, matchedIndices: [] };
    }

    return {
      statusCode: 200,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(parsed)
    };
  } catch (err) {
    return { statusCode: 500, body: JSON.stringify({ error: err.message }) };
  }
};
