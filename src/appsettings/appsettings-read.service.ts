import { Injectable } from '@nestjs/common';
import { DatabaseReadRepository } from '../database/database-read.repository';
import { Query, validateKeys } from '../database-reads/read-query';
import { configuredBusinessEmail } from '../documents/business-contact';

@Injectable()
export class AppSettingsReadService {
  constructor(private readonly repository: DatabaseReadRepository) {}

  async currentSettings(query: Query) {
    validateKeys(query, []);
    const settings = (await this.repository.rows('AppSettings'))[0];
    if (!settings) {
      throw this.repository.notFound('SETTINGS_NOT_FOUND', 'Application settings not found');
    }
    const values = this.repository.parseJson(settings.settings);
    return {
      data: {
        id: settings.id,
        settings: { ...values, businessEmail: configuredBusinessEmail(values) },
      },
    };
  }
}
