package com.monitorplatform.core;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.scheduling.annotation.EnableScheduling;

@SpringBootApplication
@EnableScheduling
public class MonitorCoreApplication {

    public static void main(String[] args) {
        SpringApplication.run(MonitorCoreApplication.class, args);
    }
}
