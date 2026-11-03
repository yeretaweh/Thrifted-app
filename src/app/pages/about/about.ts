import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Icon } from '../../components/icon/icon';
import { SmartImg } from '../../components/smart-img/smart-img';
import { photoUrl } from '../../data/images';
import { SELLERS } from '../../data/sellers';

@Component({
  selector: 'app-about',
  imports: [RouterLink, SmartImg, Icon],
  templateUrl: './about.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class About {
  protected readonly hero = photoUrl('thriftStore', { w: 1800, h: 800 });
  protected readonly story = photoUrl('knitRack', { w: 900, h: 1100 });
  protected readonly sellerCount = SELLERS.length;
  protected readonly totalSales = SELLERS.reduce((s, x) => s + x.sales, 0);
}
