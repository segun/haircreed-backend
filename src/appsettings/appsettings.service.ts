import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { isEmail } from 'class-validator';
import db, { id } from '../database/database';
import { DEFAULT_BUSINESS_EMAIL } from '../documents/business-contact';
import {
  AppSettings,
  Settings,
  UpdateAppSettingsDto,
} from './dto/appsettings.dto';

function withBusinessEmail(settings: Settings, previous?: Settings): Settings {
  const input = settings.businessEmail ?? previous?.businessEmail ?? DEFAULT_BUSINESS_EMAIL;
  if (typeof input !== 'string' || (input.trim() && !isEmail(input.trim()))) {
    throw new BadRequestException('Enter a valid business email address');
  }
  return { ...settings, businessEmail: input.trim() || DEFAULT_BUSINESS_EMAIL };
}

@Injectable()
export class AppSettingsService {
  async findOne(id: string): Promise<AppSettings> {
    const findOneResponse = await db.query({
      AppSettings: { $: { where: { id } } },
    });

    if (findOneResponse.AppSettings.length === 0) {
      throw new NotFoundException(`AppSettings with ID "${id}" not found`);
    }
    return findOneResponse.AppSettings[0];
  }

  async create(createAppSettingsDto: UpdateAppSettingsDto): Promise<AppSettings> {
    const newId = id();
    await db.transact(
      db.tx.AppSettings[newId].create({
        settings: withBusinessEmail(createAppSettingsDto.settings),
      }),
    );
    return this.findOne(newId);
  }

  async update(
    id: string,
    updateAppSettingsDto: UpdateAppSettingsDto,
  ): Promise<AppSettings> {
    // Ensure the record exists before attempting an update.
    const existing = await this.findOne(id);

    await db.transact(
      db.tx.AppSettings[id].update({
        settings: withBusinessEmail(updateAppSettingsDto.settings, existing.settings),
      }),
    );

    return this.findOne(id);
  }
}
