export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Méthode non autorisée' });
  }

  try {
    const { imageBase64, mimeType, calibrationHistory = [], userNote = '', profileGoal = '' } = req.body;

    if (!imageBase64) {
      return res.status(400).json({ error: 'Image manquante' });
    }

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return res.status(500).json({ error: 'Clé GEMINI_API_KEY manquante dans les variables d\'environnement Vercel.' });
    }

    const calibrationContext =
      calibrationHistory.length > 0
        ? `\nMÉMOIRE DE CALIBRATION PERSONNELLE DE CET UTILISATEUR (Apprends de ses corrections passées pour calibrer tes poids, marques et cuissons) :\n` +
          calibrationHistory
            .slice(-15)
            .map(
              (c, i) =>
                `${i + 1}. Plat: "${c.mealName}" | Estimation IA initiale: ${c.aiKcal} kcal (${c.aiProt}g P, ${c.aiCarb}g G, ${c.aiFat}g L) -> Valeur réelle validée: ${c.realKcal} kcal (${c.realProt}g P, ${c.realCarb}g G, ${c.realFat}g L). Note utilisateur: "${c.note || 'aucune'}"`
            )
            .join('\n')
        : '';

    const systemPrompt = `Tu es un nutritionniste sportif expert en vision par ordinateur et estimation de macronutriments.
Analyse la photo de ce repas avec une précision chirurgicale :
1. Identifie chaque aliment, sauce et accompagnement séparément.
2. Estime les grammes réels en utilisant les repères d'échelle dans l'image (assiette standard 26cm, couverts, verre, contenant).
3. Prends en compte le mode de cuisson (matière grasse ajoutée, grillé, vapeur) et les habitudes connues de l'utilisateur.
${profileGoal ? `Objectif de l'utilisateur : ${profileGoal}.` : ''}
${calibrationContext}
${userNote ? `\nPRÉCISION DONNÉE PAR L'UTILISATEUR POUR CE REPAS : "${userNote}"` : ''}

Réponds UNIQUEMENT avec un objet JSON valide suivant strictement ce format :
{
  "mealName": "Nom précis et appétissant du repas",
  "ingredients": [
    { "name": "Aliment 1", "grams": 150, "kcal": 240, "prot": 30, "carb": 0, "fat": 12 }
  ],
  "total": {
    "kcal": 550,
    "prot": 42,
    "carb": 55,
    "fat": 16
  },
  "confidence": 88,
  "tip": "Conseil court ou question de calibration (ex: 'Si la sauce est au skyr plutôt qu\'à la crème, retire ~60 kcal')"
}`;

    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent?key=${apiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [
            {
              parts: [
                { text: systemPrompt },
                {
                  inline_data: {
                    mime_type: mimeType || 'image/jpeg',
                    data: imageBase64,
                  },
                },
              ],
            },
          ],
          generationConfig: {
            response_mime_type: 'application/json',
            temperature: 0.15,
          },
        }),
      }
    );

    const data = await response.json();
    if (!response.ok) {
      return res.status(response.status).json({ error: data.error?.message || 'Erreur API Gemini' });
    }

    const rawText = data.candidates?.[0]?.content?.parts?.[0]?.text;
    const parsed = JSON.parse(rawText);
    return res.status(200).json(parsed);
  } catch (error) {
    return res.status(500).json({ error: error.message || 'Erreur serveur lors de l\'analyse' });
  }
}
