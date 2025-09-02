import { describe, expect, it, vi, beforeEach } from "vitest";

// Interfaces for type safety
interface ClarityResponse<T> {
  ok: boolean;
  value: T | number; // number for error codes
}

interface StudentRecord {
  owner: string;
  registeredAt: number;
  active: boolean;
  outcomeCount: number;
}

interface AuthorizedLogger {
  role: string;
  addedAt: number;
  canUpdate: boolean;
  canDelete: boolean;
}

interface OutcomeRecord {
  studentId: string;
  logger: string;
  description: string;
  metadata: string;
  outcomeType: number;
  timestamp: number;
  blockHeight: number;
  tags: string[];
  version: number;
  active: boolean;
}

interface OutcomeVersion {
  description: string;
  metadata: string;
  updatedBy: string;
  updateTimestamp: number;
}

interface ContractState {
  paused: boolean;
  admin: string;
  globalOutcomeCounter: number;
  students: Map<string, StudentRecord>;
  authorizedLoggers: Map<string, AuthorizedLogger>; // key: `${studentId}-${logger}`
  outcomes: Map<number, OutcomeRecord>;
  outcomeVersions: Map<string, OutcomeVersion>; // key: `${outcomeId}-${version}`
  studentOutcomeIds: Map<string, number[]>;
}

// Mock contract implementation
class OutcomeLoggerMock {
  private state: ContractState = {
    paused: false,
    admin: "deployer",
    globalOutcomeCounter: 0,
    students: new Map(),
    authorizedLoggers: new Map(),
    outcomes: new Map(),
    outcomeVersions: new Map(),
    studentOutcomeIds: new Map(),
  };

  private MAX_DESCRIPTION_LEN = 256;
  private MAX_METADATA_LEN = 512;
  private MAX_TAGS = 10;
  private MAX_TAG_LEN = 50;
  private UPDATE_WINDOW_BLOCKS = 144;
  private MAX_OUTCOMES_PER_STUDENT = 1000;

  private ERR_UNAUTHORIZED = 100;
  private ERR_INVALID_STUDENT = 101;
  private ERR_INVALID_DESCRIPTION = 102;
  private ERR_INVALID_METADATA = 103;
  private ERR_INVALID_TYPE = 104;
  private ERR_OUTCOME_NOT_FOUND = 105;
  private ERR_ALREADY_LOGGED = 106;
  private ERR_UPDATE_WINDOW_EXPIRED = 107;
  private ERR_MAX_OUTCOMES_REACHED = 108;
  private ERR_INVALID_TAG = 109;
  private ERR_NO_PERMISSION_TO_UPDATE = 110;
  private ERR_PAUSED = 112;
  private ERR_INVALID_VERSION = 113;

  // Mock block height and time
  private mockBlockHeight = 1000;
  private mockTime = Date.now();

  // Helper to simulate block advancement
  advanceBlock(blocks: number) {
    this.mockBlockHeight += blocks;
    this.mockTime += blocks * 10 * 60 * 1000; // 10 min per block
  }

  setAdmin(caller: string, newAdmin: string): ClarityResponse<boolean> {
    if (caller !== this.state.admin) {
      return { ok: false, value: this.ERR_UNAUTHORIZED };
    }
    this.state.admin = newAdmin;
    return { ok: true, value: true };
  }

  pauseContract(caller: string): ClarityResponse<boolean> {
    if (caller !== this.state.admin) {
      return { ok: false, value: this.ERR_UNAUTHORIZED };
    }
    this.state.paused = true;
    return { ok: true, value: true };
  }

  unpauseContract(caller: string): ClarityResponse<boolean> {
    if (caller !== this.state.admin) {
      return { ok: false, value: this.ERR_UNAUTHORIZED };
    }
    this.state.paused = false;
    return { ok: true, value: true };
  }

  registerStudent(caller: string, studentId: string): ClarityResponse<boolean> {
    if (this.state.paused) {
      return { ok: false, value: this.ERR_PAUSED };
    }
    const key = studentId;
    if (this.state.students.has(key)) {
      return { ok: false, value: this.ERR_ALREADY_LOGGED };
    }
    this.state.students.set(key, {
      owner: caller,
      registeredAt: this.mockBlockHeight,
      active: true,
      outcomeCount: 0,
    });
    return { ok: true, value: true };
  }

  addAuthorizedLogger(
    caller: string,
    studentId: string,
    logger: string,
    role: string,
    canUpdate: boolean,
    canDelete: boolean
  ): ClarityResponse<boolean> {
    if (this.state.paused) {
      return { ok: false, value: this.ERR_PAUSED };
    }
    const student = this.state.students.get(studentId);
    if (!student || (student.owner !== caller && caller !== this.state.admin)) {
      return { ok: false, value: this.ERR_UNAUTHORIZED };
    }
    const loggerKey = `${studentId}-${logger}`;
    if (this.state.authorizedLoggers.has(loggerKey)) {
      return { ok: false, value: this.ERR_ALREADY_LOGGED };
    }
    this.state.authorizedLoggers.set(loggerKey, {
      role,
      addedAt: this.mockBlockHeight,
      canUpdate,
      canDelete,
    });
    return { ok: true, value: true };
  }

  logOutcome(
    caller: string,
    studentId: string,
    description: string,
    metadata: string,
    outcomeType: number,
    tags: string[]
  ): ClarityResponse<number> {
    if (this.state.paused) {
      return { ok: false, value: this.ERR_PAUSED };
    }
    const loggerKey = `${studentId}-${caller}`;
    if (!this.state.authorizedLoggers.has(loggerKey)) {
      return { ok: false, value: this.ERR_UNAUTHORIZED };
    }
    const student = this.state.students.get(studentId);
    if (!student || !student.active) {
      return { ok: false, value: this.ERR_INVALID_STUDENT };
    }
    if (student.outcomeCount >= this.MAX_OUTCOMES_PER_STUDENT) {
      return { ok: false, value: this.ERR_MAX_OUTCOMES_REACHED };
    }
    if (description.length === 0 || description.length > this.MAX_DESCRIPTION_LEN) {
      return { ok: false, value: this.ERR_INVALID_DESCRIPTION };
    }
    if (metadata.length > this.MAX_METADATA_LEN) {
      return { ok: false, value: this.ERR_INVALID_METADATA };
    }
    if (tags.length > this.MAX_TAGS || tags.some(tag => tag.length === 0 || tag.length > this.MAX_TAG_LEN)) {
      return { ok: false, value: this.ERR_INVALID_TAG };
    }
    const outcomeId = ++this.state.globalOutcomeCounter;
    this.state.outcomes.set(outcomeId, {
      studentId,
      logger: caller,
      description,
      metadata,
      outcomeType,
      timestamp: this.mockTime,
      blockHeight: this.mockBlockHeight,
      tags,
      version: 1,
      active: true,
    });
    const versionKey = `${outcomeId}-1`;
    this.state.outcomeVersions.set(versionKey, {
      description,
      metadata,
      updatedBy: caller,
      updateTimestamp: this.mockTime,
    });
    const currentIds = this.state.studentOutcomeIds.get(studentId) ?? [];
    currentIds.push(outcomeId);
    this.state.studentOutcomeIds.set(studentId, currentIds);
    student.outcomeCount++;
    return { ok: true, value: outcomeId };
  }

  updateOutcome(
    caller: string,
    outcomeId: number,
    newDescription: string,
    newMetadata: string
  ): ClarityResponse<number> {
    if (this.state.paused) {
      return { ok: false, value: this.ERR_PAUSED };
    }
    const outcome = this.state.outcomes.get(outcomeId);
    if (!outcome) {
      return { ok: false, value: this.ERR_OUTCOME_NOT_FOUND };
    }
    const loggerKey = `${outcome.studentId}-${caller}`;
    const auth = this.state.authorizedLoggers.get(loggerKey);
    if (!auth || !auth.canUpdate) {
      return { ok: false, value: this.ERR_NO_PERMISSION_TO_UPDATE };
    }
    if (this.mockBlockHeight - outcome.blockHeight >= this.UPDATE_WINDOW_BLOCKS) {
      return { ok: false, value: this.ERR_UPDATE_WINDOW_EXPIRED };
    }
    if (newDescription.length === 0 || newDescription.length > this.MAX_DESCRIPTION_LEN) {
      return { ok: false, value: this.ERR_INVALID_DESCRIPTION };
    }
    if (newMetadata.length > this.MAX_METADATA_LEN) {
      return { ok: false, value: this.ERR_INVALID_METADATA };
    }
    const newVersion = outcome.version + 1;
    outcome.version = newVersion;
    outcome.description = newDescription; // Update latest in outcome
    outcome.metadata = newMetadata;
    const versionKey = `${outcomeId}-${newVersion}`;
    this.state.outcomeVersions.set(versionKey, {
      description: newDescription,
      metadata: newMetadata,
      updatedBy: caller,
      updateTimestamp: this.mockTime,
    });
    return { ok: true, value: newVersion };
  }

  getOutcome(outcomeId: number): ClarityResponse<OutcomeRecord | null> {
    return { ok: true, value: this.state.outcomes.get(outcomeId) ?? null };
  }

  getOutcomeVersion(outcomeId: number, version: number): ClarityResponse<OutcomeVersion | null> {
    const key = `${outcomeId}-${version}`;
    return { ok: true, value: this.state.outcomeVersions.get(key) ?? null };
  }

  listOutcomesForStudent(studentId: string): ClarityResponse<number[]> {
    return { ok: true, value: this.state.studentOutcomeIds.get(studentId) ?? [] };
  }

  isContractPaused(): ClarityResponse<boolean> {
    return { ok: true, value: this.state.paused };
  }

  getStudentInfo(studentId: string): ClarityResponse<StudentRecord | null> {
    return { ok: true, value: this.state.students.get(studentId) ?? null };
  }

  getAuthorizedLogger(studentId: string, logger: string): ClarityResponse<AuthorizedLogger | null> {
    const key = `${studentId}-${logger}`;
    return { ok: true, value: this.state.authorizedLoggers.get(key) ?? null };
  }
}

// Test setup
const accounts = {
  deployer: "deployer",
  parent: "parent",
  educator: "educator",
  student1: "student1",
  student2: "student2",
  unauthorized: "unauthorized",
};

describe("OutcomeLogger Contract", () => {
  let contract: OutcomeLoggerMock;

  beforeEach(() => {
    contract = new OutcomeLoggerMock();
    vi.resetAllMocks();
  });

  it("should allow admin to pause and unpause the contract", () => {
    const pauseResult = contract.pauseContract(accounts.deployer);
    expect(pauseResult).toEqual({ ok: true, value: true });
    expect(contract.isContractPaused()).toEqual({ ok: true, value: true });

    const registerDuringPause = contract.registerStudent(accounts.parent, accounts.student1);
    expect(registerDuringPause).toEqual({ ok: false, value: 112 });

    const unpauseResult = contract.unpauseContract(accounts.deployer);
    expect(unpauseResult).toEqual({ ok: true, value: true });
    expect(contract.isContractPaused()).toEqual({ ok: true, value: false });
  });

  it("should prevent non-admin from pausing", () => {
    const pauseResult = contract.pauseContract(accounts.unauthorized);
    expect(pauseResult).toEqual({ ok: false, value: 100 });
  });

  it("should register a student", () => {
    const registerResult = contract.registerStudent(accounts.parent, accounts.student1);
    expect(registerResult).toEqual({ ok: true, value: true });

    const studentInfo = contract.getStudentInfo(accounts.student1);
    expect(studentInfo).toEqual({
      ok: true,
      value: expect.objectContaining({
        owner: accounts.parent,
        active: true,
        outcomeCount: 0,
      }),
    });
  });

  it("should prevent duplicate student registration", () => {
    contract.registerStudent(accounts.parent, accounts.student1);
    const duplicateResult = contract.registerStudent(accounts.parent, accounts.student1);
    expect(duplicateResult).toEqual({ ok: false, value: 106 });
  });

  it("should add authorized logger", () => {
    contract.registerStudent(accounts.parent, accounts.student1);
    const addLoggerResult = contract.addAuthorizedLogger(
      accounts.parent,
      accounts.student1,
      accounts.educator,
      "educator",
      true,
      false
    );
    expect(addLoggerResult).toEqual({ ok: true, value: true });

    const loggerInfo = contract.getAuthorizedLogger(accounts.student1, accounts.educator);
    expect(loggerInfo).toEqual({
      ok: true,
      value: expect.objectContaining({
        role: "educator",
        canUpdate: true,
        canDelete: false,
      }),
    });
  });

  it("should prevent unauthorized addition of logger", () => {
    contract.registerStudent(accounts.parent, accounts.student1);
    const addLoggerResult = contract.addAuthorizedLogger(
      accounts.unauthorized,
      accounts.student1,
      accounts.educator,
      "educator",
      true,
      false
    );
    expect(addLoggerResult).toEqual({ ok: false, value: 100 });
  });

  it("should log an outcome", () => {
    contract.registerStudent(accounts.parent, accounts.student1);
    contract.addAuthorizedLogger(
      accounts.parent,
      accounts.student1,
      accounts.educator,
      "educator",
      true,
      false
    );

    const logResult = contract.logOutcome(
      accounts.educator,
      accounts.student1,
      "Achieved reading milestone",
      "Details on assessment",
      0,
      ["reading", "special-needs"]
    );
    expect(logResult).toEqual({ ok: true, value: 1 });

    const outcome = contract.getOutcome(1);
    expect(outcome).toEqual({
      ok: true,
      value: expect.objectContaining({
        studentId: accounts.student1,
        description: "Achieved reading milestone",
        outcomeType: 0,
        tags: ["reading", "special-needs"],
        version: 1,
      }),
    });

    const studentOutcomes = contract.listOutcomesForStudent(accounts.student1);
    expect(studentOutcomes).toEqual({ ok: true, value: [1] });

    const studentInfo = contract.getStudentInfo(accounts.student1);
    expect(studentInfo.value?.outcomeCount).toBe(1);
  });

  it("should prevent unauthorized logging", () => {
    contract.registerStudent(accounts.parent, accounts.student1);
    const logResult = contract.logOutcome(
      accounts.unauthorized,
      accounts.student1,
      "Invalid log",
      "Details",
      0,
      []
    );
    expect(logResult).toEqual({ ok: false, value: 100 });
  });

  it("should prevent invalid description in logging", () => {
    contract.registerStudent(accounts.parent, accounts.student1);
    contract.addAuthorizedLogger(
      accounts.parent,
      accounts.student1,
      accounts.educator,
      "educator",
      true,
      false
    );

    const longDesc = "a".repeat(257);
    const logResult = contract.logOutcome(
      accounts.educator,
      accounts.student1,
      longDesc,
      "Details",
      0,
      []
    );
    expect(logResult).toEqual({ ok: false, value: 102 });
  });

  it("should update an outcome within window", () => {
    contract.registerStudent(accounts.parent, accounts.student1);
    contract.addAuthorizedLogger(
      accounts.parent,
      accounts.student1,
      accounts.educator,
      "educator",
      true,
      false
    );
    contract.logOutcome(
      accounts.educator,
      accounts.student1,
      "Original desc",
      "Original meta",
      0,
      []
    );

    const updateResult = contract.updateOutcome(
      accounts.educator,
      1,
      "Updated desc",
      "Updated meta"
    );
    expect(updateResult).toEqual({ ok: true, value: 2 });

    const outcome = contract.getOutcome(1);
    expect(outcome.value?.version).toBe(2);
    expect(outcome.value?.description).toBe("Updated desc");

    const version2 = contract.getOutcomeVersion(1, 2);
    expect(version2).toEqual({
      ok: true,
      value: expect.objectContaining({
        description: "Updated desc",
        metadata: "Updated meta",
      }),
    });
  });

  it("should prevent update after window expires", () => {
    contract.registerStudent(accounts.parent, accounts.student1);
    contract.addAuthorizedLogger(
      accounts.parent,
      accounts.student1,
      accounts.educator,
      "educator",
      true,
      false
    );
    contract.logOutcome(
      accounts.educator,
      accounts.student1,
      "Original",
      "Meta",
      0,
      []
    );

    contract.advanceBlock(145); // Beyond window

    const updateResult = contract.updateOutcome(
      accounts.educator,
      1,
      "Updated",
      "New meta"
    );
    expect(updateResult).toEqual({ ok: false, value: 107 });
  });

  it("should prevent update without permission", () => {
    contract.registerStudent(accounts.parent, accounts.student1);
    contract.addAuthorizedLogger(
      accounts.parent,
      accounts.student1,
      accounts.educator,
      "educator",
      false, // cannot update
      false
    );
    contract.logOutcome(
      accounts.educator,
      accounts.student1,
      "Original",
      "Meta",
      0,
      []
    );

    const updateResult = contract.updateOutcome(
      accounts.educator,
      1,
      "Updated",
      "New meta"
    );
    expect(updateResult).toEqual({ ok: false, value: 110 });
  });

  it("should enforce max outcomes per student", () => {
    contract.registerStudent(accounts.parent, accounts.student1);
    contract.addAuthorizedLogger(
      accounts.parent,
      accounts.student1,
      accounts.educator,
      "educator",
      true,
      false
    );

    // Simulate max logs
    for (let i = 0; i < 1000; i++) {
      contract.logOutcome(
        accounts.educator,
        accounts.student1,
        `Desc ${i}`,
        "Meta",
        0,
        []
      );
    }

    const excessLog = contract.logOutcome(
      accounts.educator,
      accounts.student1,
      "Excess",
      "Meta",
      0,
      []
    );
    expect(excessLog).toEqual({ ok: false, value: 108 });
  });
});