import { Component, HostListener } from '@angular/core';
import { CommonModule } from '@angular/common';

interface ClickBubble {
  id: number;
  x: number;
  y: number;
  dx: number;
  dy: number;
  size: number;
  delay: number;
}

interface ActiviteAquatique {
  id: 'aquabike' | 'aquapower' | 'aquagym';
  numero: string;
  titre: string;
  sousTitre: string;
  description: string;
  imageUrl: string;
  placeholderPath: string;
  rythme: string;
  tarifUnite: string;
  creneaux: string[];
  accentCouleur: string;
  imageDroite: boolean;
}

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './app.html',
  styleUrl: './app.scss',
})
export class App {
  imageManquante: Record<string, boolean> = {};
  bulles: ClickBubble[] = [];
  private prochaineBulleId = 0;

  activites: ActiviteAquatique[] = [
    {
      id: 'aquabike',
      numero: '01',
      titre: 'Aquabike',
      sousTitre: 'Cardio & tonus en immersion',
      description:
        'Des séances dynamiques de 45 minutes sur vélo aquatique pour sculpter la silhouette, stimuler l’endurance et soulager les articulations, du lundi au samedi en journée et en soirée.',
      imageUrl: '/images/aquabike.jpg',
      placeholderPath: 'public/images/aquabike.jpg',
      rythme: '11 cours / semaine • 45 min',
      tarifUnite: '17 € / séance',
      creneaux: [
        'Lun : 18h30, 19h30, 20h15',
        'Mer : 17h45, 18h30, 19h30, 20h15',
        'Ven : 12h30 • Sam : 9h, 9h45, 10h30',
      ],
      accentCouleur: '#0f8b9e',
      imageDroite: true,
    },
    {
      id: 'aquapower',
      numero: '02',
      titre: 'Aquapower',
      sousTitre: 'Énergie & intensité aquatique',
      description:
        'Un entraînement aquatique soutenu de 45 minutes pour dépenser un maximum d’énergie, renforcer l’ensemble du corps et gagner en tonicité dans une ambiance motivante.',
      imageUrl: '/images/aquapower.jpg',
      placeholderPath: 'public/images/aquapower.jpg',
      rythme: '4 cours / semaine • 45 min',
      tarifUnite: '14 € / séance',
      creneaux: ['Mar : 18h30, 19h15', 'Jeu : 18h30, 19h15'],
      accentCouleur: '#16697a',
      imageDroite: false,
    },
    {
      id: 'aquagym',
      numero: '03',
      titre: 'Aquagym (seniors)',
      sousTitre: 'Mobilité, douceur & convivialité',
      description:
        'Des cours de 45 minutes en journée pensés pour préserver la mobilité, l’équilibre et la vitalité en douceur, tout en profitant d’un moment convivial et encadré.',
      imageUrl: '/images/aquagym.jpg',
      placeholderPath: 'public/images/aquagym.jpg',
      rythme: '6 cours / semaine • 45 min',
      tarifUnite: '13 € / séance',
      creneaux: [
        'Lun : 13h00, 13h45',
        'Mar : 9h45, 10h30',
        'Jeu : 10h00, 10h45',
      ],
      accentCouleur: '#2b8a9e',
      imageDroite: true,
    },
  ];

  marquerImageAbsente(id: string): void {
    this.imageManquante[id] = true;
  }

  @HostListener('document:click', ['$event'])
  afficherBulles(event: MouseEvent): void {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return;
    }

    const idDepart = this.prochaineBulleId;
    const nouvellesBulles = Array.from({ length: 9 }, (_, index) => {
      const angle = (index / 9) * Math.PI * 2;
      const distance = 24 + Math.random() * 28;

      return {
        id: idDepart + index,
        x: event.clientX,
        y: event.clientY,
        dx: Math.cos(angle) * distance,
        dy: Math.sin(angle) * distance,
        size: 5 + Math.random() * 7,
        delay: Math.random() * 90,
      };
    });

    this.prochaineBulleId += nouvellesBulles.length;
    this.bulles = [...this.bulles, ...nouvellesBulles];

    window.setTimeout(() => {
      const ids = new Set(nouvellesBulles.map((bulle) => bulle.id));
      this.bulles = this.bulles.filter((bulle) => !ids.has(bulle.id));
    }, 850);
  }
}