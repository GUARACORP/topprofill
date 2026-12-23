import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parsePrequalText } from '../server/parser.mjs';

const teamsSample = `Nom Prénom :
	Adel LAMARTI

Lien Boond :
	https://ui.boondmanager.com/candidates/215314/actions

Profil / Poste recherché :
	Product Manager / Product Owner / Chef de projet

Situation actuelle (en poste / en recherche, préciser client actuel) :
	en recherche depuis octobre 2026

Pourquoi en recherche (préciser depuis quand en recherche / dernier poste) : 
	Fin de congé de reclassement

Compétences principales (préciser nbre d'année par techno) : 
	
Rôles : fonctionnel (+) mais aussi de la technique (xp Ingénieur développement logiciel)
Missions : Stratégie et pilotage de l'offre, Analyse marché, définition des besoins, proposition de valeur, priorisation et Go-To-Market, Vision stratégique produits & services, roadmaps, delivery et gestion du cycle de vie des offres, Leadership transverse, Coordination des équipes pluridisciplinaires transverses, Gestion de projets, management local et à distance, contexte international

Outils : Jira mais très adaptable
Méthodologies : Agile
Certifié PSPO 1 et PSM 1


Expérience totale (préciser expérience total en IT et par métiers si concerné) : 
	+15xp

Localisation actuelle :  
	Villenave d'Ornon

Mobilité (préciser a quelle fréquence mobile / si ouvert au déménagement / si proche dans la ville concernée) :
	Gironde

Disponibilité (si préavis, préciser la durée et si négociable) :
	ASAP

Salaire actuel :
	
84k€ sur son dernier poste avec 17xp d'ancienneté


Prétentions salariales / TJM :   
	50k

Prétentions minimum (demander "en dessous de quelle rem je ne vous appelle pas pour une opportunité?")
	50k

Freelance ou salarié : (si indep, ouvert au CDI?) 
	CDI

Process en cours (demander si positionné chez client final, via quelle ESN ?) : 
	Que des appels mais rien de concrets

Podium critères / souhaits de mission :
	/

Perso (Top perso, très bonne, bonne perso + s'il s'exprime bien + autre) : 
	Top perso !

Anglais (Débutant / Intermédiaire / Professionnel / Courant) :
	Professionnel (espagnol aussi)

Permis ? Véhiculé ?
	Oui`;

const boondInlineSample = `Nom Prénom :Adel LAMARTILien Boond :https://ui.boondmanager.com/candidates/215314/actionsProfil / Poste recherché :Product Manager / Product Owner / Chef de projetSituation actuelle (en poste / en recherche, préciser client actuel) :en recherche depuis octobre 2026Pourquoi en recherche (préciser depuis quand en recherche / dernier poste) : Fin de congé de reclassementCompétences principales (préciser nbre d'année par techno) : Rôles : fonctionnel (+) mais aussi de la technique (xp Ingénieur développement logiciel)Missions : Stratégie et pilotage de l'offre, Analyse marché, définition des besoins, proposition de valeur, priorisation et Go-To-Market, Vision stratégique produits & services, roadmaps, delivery et gestion du cycle de vie des offres, Leadership transverse, Coordination des équipes pluridisciplinaires transverses, Gestion de projets, management local et à distance, contexte internationalOutils : Jira mais très adaptableMéthodologies : AgileCertifié PSPO 1 et PSM 1Expérience totale (préciser expérience total en IT et par métiers si concerné) : +15xpLocalisation actuelle : Villenave d'OrnonMobilité (préciser a quelle fréquence mobile / si ouvert au déménagement / si proche dans la ville concernée) :GirondeDisponibilité (si préavis, préciser la durée et si négociable) :ASAPSalaire actuel :84k€ sur son dernier poste avec 17xp d'anciennetéPrétentions salariales / TJM : 50kPrétentions minimum (demander "en dessous de quelle rem je ne vous appelle pas pour une opportunité?")50kFreelance ou salarié : (si indep, ouvert au CDI?) CDIProcess en cours (demander si positionné chez client final, via quelle ESN ?) : Que des appels mais rien de concretsPodium critères / souhaits de mission :/Perso (Top perso, très bonne, bonne perso + s'exprime bien + autre) : Top perso !Anglais (Débutant / Intermédiaire / Professionnel / Courant) :Professionnel (espagnol aussi)Permis ? Véhiculé ?Oui`;

for (const [label, sample] of [['Teams', teamsSample], ['Boond collé', boondInlineSample]]) {
  test(`extraction ${label}`, () => {
    const p = parsePrequalText(sample);
    assert.equal(p.name, 'Adel LAMARTI');
    assert.equal(p.boondUrl, 'https://ui.boondmanager.com/candidates/215314/actions');
    assert.equal(p.role, 'Product Manager / Product Owner / Chef de projet');
    assert.equal(p.suggestedCategory, 'Chef de projet');
    assert.ok(p.availability.includes('ASAP'));
    assert.ok(p.availability.includes("Villenave d'Ornon"));
    assert.ok(p.availability.includes('CDI'));
    assert.ok(p.salary.includes('+15xp'));
    assert.ok(p.salary.includes('50k'));
    assert.ok(p.skills.includes('Jira'));
    assert.ok(p.skills.includes('Agile'));
    assert.ok(p.skills.includes('PSPO 1 et PSM 1'));
    assert.equal(p.perso, 'Top perso !');
    assert.ok(p.notes.includes('octobre 2026'));
    assert.ok(p.notes.includes('Gironde'));
    assert.ok(p.notes.includes('Professionnel (espagnol aussi)'));
  });
}
