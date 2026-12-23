export const frederic = `Nom Prénom :
	Frédéric DUCHER

Lien Boond :
	https://ui.boondmanager.com/candidates/175108/actions

Profil / Poste recherché :
	Chef de Projet PMP · Responsable ERP

Situation actuelle (en poste / en recherche, préciser client actuel) :
	été en mission jusque mi-décembre

Pourquoi en recherche (préciser depuis quand en recherche / dernier poste) : 
	veut déménager sur bordeaux car sa femme veut demander une mutation

Compétences principales (préciser nbre d'année par techno) : 
	
Rôles : technique (bonnes connaissances, formation développeur), fonctionnel (+)
Missions : 
Gestion de projet (PMP, Agile / Scrum)
Implémentation ERP (Odoo)
Conduite du changement
Formation utilisateurs terrain
Business Analysis & AMOA
Automatisation de processus (Make, n8n)
Spécifications fonctionnelles
Coordination IT / métiers
Pilotage budgétaire (~2 M€)
Outils : ERP (Odoo), SAP Fico (peu), AzureDevops, Jira, O365
Méthodologies : Agile, PMP (certifié)
Certifications :
PMP, PMI, sept. 2026
Credential n° 4509439, valide jusqu'en 2029
Certifié Agile, ORIIONS 2026
OPQUAST, Qualité Web


Expérience totale (préciser expérience total en IT et par métiers si concerné) : 
	6xp

Localisation actuelle :  
	Val d'Arc

Mobilité (préciser a quelle fréquence mobile / si ouvert au déménagement / si proche dans la ville concernée) :
	Bordeaux pour déménager

Disponibilité (si préavis, préciser la durée et si négociable) :
	Mi-Janvier le temps de déménager

Salaire actuel :
	/

Prétentions salariales / TJM :   
	52k

Prétentions minimum (demander "en dessous de quelle rem je ne vous appelle pas pour une opportunité?")
	52k négociable

Freelance ou salarié : (si indep, ouvert au CDI?) 
	CDI

Process en cours (demander si positionné chez client final, via quelle ESN ?) : 
	2 pistes (a passé un deuxième entretien avec un éditeur logiciel)

Podium critères / souhaits de mission :
	/

Perso (Top perso, très bonne, bonne perso + s'il s'exprime bien + autre) : 
	très bonne perso !!

Anglais (Débutant / Intermédiaire / Professionnel / Courant) :
	B2

Permis ? Véhiculé ?
	Oui`;

// Variante "Boond collé" : tous les retours à la ligne et tabulations ont disparu.
export const fredericColle = frederic.split('\n').map(l => l.replace(/^\t/, '').trimEnd()).join('');
