import { Pipe, PipeTransform, inject } from '@angular/core';
import { LangueService } from '../services/langue.service';

@Pipe({
  name: 't',
  pure: false,
})
export class TraduirePipe implements PipeTransform {
  private readonly langue = inject(LangueService);

  transform(cle: string, params?: Record<string, string | number>): string {
    return this.langue.t(cle, params);
  }
}
