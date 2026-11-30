export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Méthode non autorisée' });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(500).json({ error: 'Clé GEMINI_API_KEY manquante dans Vercel' });
  }

  try {
    const { imageBase64, mimeType = 'image/jpeg', calibrationHistory = [], userNote = '', profileGoal = '' } = req.body || {};
    if (!imageBase64) {
      return res.status(400).json({ error: 'Aucune image fournie' });
    }

    const historyPrompt = calibrationHistory.length > 0
      ? `\nHistorique de calibration de l'utilisateur (adapte tes portions à ces références réelles) :\n` +
        calibrationHistory.map(h => `- ${h.mealName}: ${h.realKcal} kcal, ${h.realProt}g P, ${h.realCarb}g G, ${h.realFat}g L (${h.note || ''})`).join('\n')
      : '';

    const prompt = `Analyse cette photo de repas et estime ses valeurs nutritionnelles en JSON strict uniquement (sans markdown, sans texte autour).
Objectif profil : ${profileGoal}
Précision utilisateur : ${userNote || 'Aucune'}
${historyPrompt}

Format JSON attendu :
{
  "mealName": "Nom précis du plat en français",
  "ingredients": [{"name": "Aliment", "grams": 150}],
  "total": {"kcal": 520, "prot": 38, "carb": 45, "fat": 18},
  "tip": "Conseil nutritionnel court adapté à l'objectif"
}`;

    const models = ['gemini-2.5-flash-lite', 'gemini-2.0-flash', 'gemini-3.8-flash'];
    let lastError = 'Aucun modèle disponible';

    for (const model of models) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 12000);
      try {
        const response = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: controller.signal,
            body: JSON.stringify({
              contents: [{
                parts: [
                  { text: prompt },
                  { inline_data: { mime_type: mimeType, data: imageBase64 } }
                ]
              }],
              generationConfig: { responseMimeType: 'application/json', temperature: 0.2 }
            })
          }
        );
        clearTimeout(timer);
        const data = await response.json();
        if (!response.ok) {
          lastError = data?.error?.message || `Erreur HTTP ${response.status} sur ${model}`;
          continue;
        }
        const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (!rawText) {
          lastError = `Réponse vide de ${model}`;
          continue;
        }
        const parsed = JSON.parse(rawText.replace(/```json|```/g, '').trim());
        return res.status(200).json(parsed);
      } catch (err) {
        clearTimeout(timer);
        lastError = err.name === 'AbortError' ? `Délai dépassé sur ${model}` : err.message;
      }
    }

    return res.status(503).json({ error: `Tous les modèles sont occupés (${lastError}). Réessaie dans 10s.` });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}
