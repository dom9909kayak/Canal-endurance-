// Disponibilités de Dominic (heure de Montréal). C'est le seul fichier à changer pour ouvrir ou fermer des plages.
export default {
  // 0 = dimanche … 6 = samedi : [début, fin]
  semaine: {
    0: [['13:00', '21:00']],
    1: [['19:00', '22:00']],
    2: [['19:00', '22:00']],
    3: [['19:00', '22:00']],
    4: [['19:00', '22:00']],
    5: [['17:00', '22:00']],
    6: [['13:00', '21:00']],
  },
  // Journées complètement fermées
  ferme: ['2026-12-24', '2026-12-25', '2026-12-31', '2027-01-01'],
  // Plages bloquées un jour précis, ex. : '2027-01-05': [['19:00', '20:30']]
  bloque: {},
  // Secteurs pour les massages et les tests de lactate à domicile (mêmes noms que dans rendez-vous.html)
  secteurs: ['Lachine', 'Dorval', 'Pointe-Claire', 'LaSalle', 'Verdun', 'Saint-Henri', 'Griffintown'],
  // Adresse du script Google qui met l'agenda à jour (vide = désactivé)
  agenda: 'https://script.google.com/macros/s/AKfycbwwXEYGRPymcLjDZ-9b0cZiyqmzXdSLyarifE5UjYnnHQjUBul9c6Jpcq17f14wwedA/exec',
  preavisHeures: 24,
  annulationHeures: 3,
  joursAffiches: 28,
  maxParPersonne: 4,
};
