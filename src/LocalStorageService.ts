'use strict';

import { Memento } from "vscode";

export default class LocalStorageService {
  constructor(private storage: Memento) { }
  public getValue<T>(key: string, defaultValue: T): T {
    return this.storage.get<T>(key, defaultValue);
  }
  /** Resolves when the value is stored. */
  public setValue<T>(key: string, value: T): Thenable<void> {
    return this.storage.update(key, value);
  }
}